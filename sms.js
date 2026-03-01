import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';
import pool, { initializeDatabase } from './db.js';
import { findMatchingHandymen, getAvailableJobsForHandyman, canHandymanAcceptJob } from './matching.js';
import { sendSMS, notifyJobAccepted, notifyJobCompleted, notifyHandymanNewJob } from './sms.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// ============================================
// DATABASE INITIALIZATION
// ============================================

async function startServer() {
    try {
        await initializeDatabase();
        console.log('✅ Database ready');
    } catch (error) {
        console.error('❌ Failed to initialize database:', error);
        process.exit(1);
    }
}

startServer();

// ============================================
// HEALTH CHECK
// ============================================

app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date() });
});

// ============================================
// JOBS - CUSTOMER ENDPOINTS
// ============================================

/**
 * POST /api/jobs/submit
 * Customer submits a new job
 */
app.post('/api/jobs/submit', async (req, res) => {
    try {
        const {
            customer_name,
            customer_phone,
            service_type,
            location_city,
            location_address,
            description,
            estimated_price,
            photos = []
        } = req.body;

        // Validate required fields
        if (!customer_name || !customer_phone || !service_type || !location_city || !location_address || !description) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        console.log(`\n📝 New job submission: ${service_type} in ${location_city}`);

        // Create or get customer user
        let customerId;
        const existingCustomer = await pool.query(
            'SELECT id FROM users WHERE phone = $1 AND user_type = $2',
            [customer_phone, 'customer']
        );

        if (existingCustomer.rows.length > 0) {
            customerId = existingCustomer.rows[0].id;
        } else {
            const newCustomer = await pool.query(
                `INSERT INTO users (id, phone, full_name, user_type) 
                 VALUES ($1, $2, $3, $4) 
                 RETURNING id`,
                [uuidv4(), customer_phone, customer_name, 'customer']
            );
            customerId = newCustomer.rows[0].id;
        }

        // Create job
        const jobId = uuidv4();
        const jobResult = await pool.query(
            `INSERT INTO jobs (
                id, customer_id, service_type, description, 
                location_city, location_address, customer_phone, 
                customer_name, estimated_price, photos
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *`,
            [
                jobId,
                customerId,
                service_type,
                description,
                location_city,
                location_address,
                customer_phone,
                customer_name,
                estimated_price || null,
                photos
            ]
        );

        const job = jobResult.rows[0];
        console.log(`✅ Job created: ${job.id}`);

        // Find matching handymen
        const matchingHandymen = await findMatchingHandymen({
            service_type,
            location_city
        });

        console.log(`🔔 Found ${matchingHandymen.length} matching handymen`);

        // Notify matching handymen
        for (const handyman of matchingHandymen) {
            try {
                await notifyHandymanNewJob(handyman, job);
            } catch (error) {
                console.error(`Failed to notify ${handyman.full_name}:`, error.message);
            }
        }

        res.status(201).json({
            success: true,
            job_id: job.id,
            message: `Job created. ${matchingHandymen.length} technicians notified.`,
            matching_handymen_count: matchingHandymen.length
        });
    } catch (error) {
        console.error('❌ Job submission error:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/jobs/:jobId
 * Get job details (for customers)
 */
app.get('/api/jobs/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;

        const result = await pool.query(
            'SELECT * FROM jobs WHERE id = $1',
            [jobId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Job not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error fetching job:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// HANDYMAN - REGISTRATION & PROFILE
// ============================================

/**
 * POST /api/handymen/register
 * Register a new handyman
 */
app.post('/api/handymen/register', async (req, res) => {
    try {
        const {
            full_name,
            phone,
            email,
            specialties,
            coverage_cities,
            profile_photo = null
        } = req.body;

        // Validate
        if (!full_name || !phone || !specialties || specialties.length === 0 || !coverage_cities || coverage_cities.length === 0) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        console.log(`\n👤 New handyman registration: ${full_name} (${phone})`);

        // Create user
        const userId = uuidv4();
        const userResult = await pool.query(
            `INSERT INTO users (id, phone, email, full_name, user_type)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [userId, phone, email || null, full_name, 'handyman']
        );

        // Create handyman profile
        const profileResult = await pool.query(
            `INSERT INTO handyman_profiles (id, specialties, coverage_cities, profile_photo, is_active, is_available)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [userId, specialties, coverage_cities, profile_photo, true, true]
        );

        console.log(`✅ Handyman registered: ${userId}`);
        console.log(`   Specialties: ${specialties.join(', ')}`);
        console.log(`   Coverage: ${coverage_cities.join(', ')}`);

        // Get available jobs for this handyman
        const availableJobs = await getAvailableJobsForHandyman(userId);
        console.log(`   Available jobs now: ${availableJobs.length}`);

        res.status(201).json({
            success: true,
            handyman_id: userId,
            profile: profileResult.rows[0],
            available_jobs_count: availableJobs.length,
            message: `Welcome ${full_name}! You have ${availableJobs.length} available jobs.`
        });
    } catch (error) {
        console.error('❌ Handyman registration error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// HANDYMAN - JOBS ENDPOINTS
// ============================================

/**
 * GET /api/handymen/:handymanId/available-jobs
 * Get available jobs for a handyman
 */
app.get('/api/handymen/:handymanId/available-jobs', async (req, res) => {
    try {
        const { handymanId } = req.params;

        const jobs = await getAvailableJobsForHandyman(handymanId);

        res.json({
            count: jobs.length,
            jobs: jobs
        });
    } catch (error) {
        console.error('Error fetching available jobs:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/handymen/:handymanId/active-jobs
 * Get active jobs for a handyman
 */
app.get('/api/handymen/:handymanId/active-jobs', async (req, res) => {
    try {
        const { handymanId } = req.params;

        const result = await pool.query(
            `SELECT * FROM jobs 
             WHERE handyman_id = $1 AND status IN ('accepted', 'in_progress')
             ORDER BY accepted_at DESC`,
            [handymanId]
        );

        res.json({
            count: result.rows.length,
            jobs: result.rows
        });
    } catch (error) {
        console.error('Error fetching active jobs:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/handymen/:handymanId/completed-jobs
 * Get completed jobs for a handyman
 */
app.get('/api/handymen/:handymanId/completed-jobs', async (req, res) => {
    try {
        const { handymanId } = req.params;

        const result = await pool.query(
            `SELECT * FROM jobs 
             WHERE handyman_id = $1 AND status = 'completed'
             ORDER BY completed_at DESC`,
            [handymanId]
        );

        res.json({
            count: result.rows.length,
            jobs: result.rows
        });
    } catch (error) {
        console.error('Error fetching completed jobs:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/jobs/:jobId/accept
 * Handyman accepts a job
 */
app.post('/api/jobs/:jobId/accept', async (req, res) => {
    try {
        const { jobId } = req.params;
        const { handyman_id } = req.body;

        if (!handyman_id) {
            return res.status(400).json({ error: 'Handyman ID required' });
        }

        console.log(`\n✅ Accepting job ${jobId} by handyman ${handyman_id}`);

        // Check job exists and is pending
        const jobResult = await pool.query(
            'SELECT * FROM jobs WHERE id = $1',
            [jobId]
        );

        if (jobResult.rows.length === 0) {
            return res.status(404).json({ error: 'Job not found' });
        }

        const job = jobResult.rows[0];

        if (job.status !== 'pending') {
            return res.status(400).json({ error: 'Job is no longer available' });
        }

        // Verify handyman can accept this job
        const canAccept = await canHandymanAcceptJob(handyman_id, {
            service_type: job.service_type,
            location_city: job.location_city
        });

        if (!canAccept) {
            return res.status(403).json({ error: 'You are not qualified for this job' });
        }

        // Update job
        const updatedResult = await pool.query(
            `UPDATE jobs 
             SET handyman_id = $1, status = $2, accepted_at = NOW()
             WHERE id = $3
             RETURNING *`,
            [handyman_id, 'accepted', jobId]
        );

        const updatedJob = updatedResult.rows[0];

        // Get handyman details for response
        const handymanResult = await pool.query(
            'SELECT full_name FROM users WHERE id = $1',
            [handyman_id]
        );

        const handymanName = handymanResult.rows[0]?.full_name || 'Technician';

        // Notify customer
        try {
            await notifyJobAccepted({
                phone: job.customer_phone,
                name: job.customer_name
            });
        } catch (error) {
            console.error('Failed to notify customer:', error.message);
        }

        console.log(`✅ Job accepted by ${handymanName}`);
        console.log(`   Customer notified: ${job.customer_phone}`);

        res.json({
            success: true,
            message: `Job accepted! Customer has been notified.`,
            job: updatedJob
        });
    } catch (error) {
        console.error('❌ Job acceptance error:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/jobs/:jobId/complete
 * Handyman completes a job
 */
app.post('/api/jobs/:jobId/complete', async (req, res) => {
    try {
        const { jobId } = req.params;
        const { handyman_id, final_amount } = req.body;

        if (!handyman_id) {
            return res.status(400).json({ error: 'Handyman ID required' });
        }

        console.log(`\n🏁 Completing job ${jobId}`);

        // Check job exists and is accepted
        const jobResult = await pool.query(
            'SELECT * FROM jobs WHERE id = $1',
            [jobId]
        );

        if (jobResult.rows.length === 0) {
            return res.status(404).json({ error: 'Job not found' });
        }

        const job = jobResult.rows[0];

        if (job.status !== 'accepted' && job.status !== 'in_progress') {
            return res.status(400).json({ error: 'Job cannot be completed in current status' });
        }

        if (job.handyman_id !== handyman_id) {
            return res.status(403).json({ error: 'You cannot complete this job' });
        }

        // Update job
        const updatedResult = await pool.query(
            `UPDATE jobs 
             SET status = $1, final_amount = $2, completed_at = NOW()
             WHERE id = $3
             RETURNING *`,
            ['completed', final_amount || job.estimated_price, jobId]
        );

        const completedJob = updatedResult.rows[0];

        // Notify customer with payment link
        try {
            await notifyJobCompleted({
                phone: job.customer_phone,
                name: job.customer_name
            }, completedJob.final_amount);
        } catch (error) {
            console.error('Failed to notify customer:', error.message);
        }

        console.log(`✅ Job completed for $${completedJob.final_amount}`);
        console.log(`   Payment link sent to: ${job.customer_phone}`);

        res.json({
            success: true,
            message: 'Job completed! Payment link sent to customer.',
            job: completedJob,
            final_amount: completedJob.final_amount
        });
    } catch (error) {
        console.error('❌ Job completion error:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// HANDYMAN - PROFILE ENDPOINTS
// ============================================

/**
 * GET /api/handymen/:handymanId
 * Get handyman profile
 */
app.get('/api/handymen/:handymanId', async (req, res) => {
    try {
        const { handymanId } = req.params;

        const result = await pool.query(
            `SELECT u.*, hp.specialties, hp.coverage_cities, hp.rating, hp.total_jobs, hp.is_available
             FROM users u
             LEFT JOIN handyman_profiles hp ON u.id = hp.id
             WHERE u.id = $1 AND u.user_type = 'handyman'`,
            [handymanId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Handyman not found' });
        }

        res.json(result.rows[0]);
    } catch (error) {
        console.error('Error fetching handyman:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * PUT /api/handymen/:handymanId/availability
 * Toggle handyman availability
 */
app.put('/api/handymen/:handymanId/availability', async (req, res) => {
    try {
        const { handymanId } = req.params;
        const { is_available } = req.body;

        const result = await pool.query(
            `UPDATE handyman_profiles 
             SET is_available = $1
             WHERE id = $2
             RETURNING *`,
            [is_available, handymanId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Handyman not found' });
        }

        res.json({
            success: true,
            is_available: result.rows[0].is_available,
            message: is_available ? 'You are now online' : 'You are now offline'
        });
    } catch (error) {
        console.error('Error updating availability:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// DEBUG ENDPOINTS
// ============================================

/**
 * GET /api/debug/users
 * Get all users (for testing)
 */
app.get('/api/debug/users', async (req, res) => {
    try {
        const result = await pool.query('SELECT id, phone, full_name, user_type FROM users ORDER BY created_at DESC');
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/debug/handymen
 * Get all handymen with details (for testing)
 */
app.get('/api/debug/handymen', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT u.id, u.phone, u.full_name, hp.specialties, hp.coverage_cities, hp.is_available
             FROM users u
             LEFT JOIN handyman_profiles hp ON u.id = hp.id
             WHERE u.user_type = 'handyman'
             ORDER BY u.created_at DESC`
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/debug/jobs
 * Get all jobs (for testing)
 */
app.get('/api/debug/jobs', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, customer_name, service_type, location_city, status, handyman_id, created_at
             FROM jobs
             ORDER BY created_at DESC`
        );
        res.json(result.rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/debug/jobs/:jobId
 * Get job details with all fields
 */
app.get('/api/debug/jobs/:jobId', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM jobs WHERE id = $1',
            [req.params.jobId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Job not found' });
        }
        res.json(result.rows[0]);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// ADMIN ENDPOINTS
// ============================================

/**
 * DELETE /api/admin/reset
 * DANGER: Clear all data (for testing only)
 */
app.delete('/api/admin/reset', async (req, res) => {
    try {
        console.log('⚠️  RESETTING DATABASE...');
        await pool.query('TRUNCATE TABLE notifications CASCADE');
        await pool.query('TRUNCATE TABLE sms_log CASCADE');
        await pool.query('TRUNCATE TABLE jobs CASCADE');
        await pool.query('TRUNCATE TABLE handyman_profiles CASCADE');
        await pool.query('TRUNCATE TABLE users CASCADE');
        console.log('✅ Database reset');
        res.json({ success: true, message: 'Database reset' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ============================================
// ERROR HANDLING
// ============================================

app.use((err, req, res, next) => {
    console.error('Server error:', err);
    res.status(500).json({ error: err.message });
});

app.listen(PORT, () => {
    console.log(`\n🚀 HandyNest Backend running on http://localhost:${PORT}`);
    console.log(`📚 API Documentation:`);
    console.log(`   Health:         GET  http://localhost:${PORT}/health`);
    console.log(`   Submit Job:     POST http://localhost:${PORT}/api/jobs/submit`);
    console.log(`   Register:       POST http://localhost:${PORT}/api/handymen/register`);
    console.log(`   Available Jobs: GET  http://localhost:${PORT}/api/handymen/:id/available-jobs`);
    console.log(`   Accept Job:     POST http://localhost:${PORT}/api/jobs/:id/accept`);
    console.log(`   Complete Job:   POST http://localhost:${PORT}/api/jobs/:id/complete`);
    console.log(`   Debug Users:    GET  http://localhost:${PORT}/api/debug/users`);
    console.log(`   Debug Jobs:     GET  http://localhost:${PORT}/api/debug/jobs`);
    console.log(`\n`);
});
