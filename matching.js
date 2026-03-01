import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

export async function initializeDatabase() {
    const client = await pool.connect();
    try {
        console.log('🔄 Initializing database schema...');

        // Users table (for both customers and handymen)
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                email TEXT UNIQUE,
                phone TEXT UNIQUE NOT NULL,
                full_name TEXT,
                user_type TEXT CHECK (user_type IN ('customer', 'handyman', 'admin')),
                password_hash TEXT,
                created_at TIMESTAMP DEFAULT NOW(),
                updated_at TIMESTAMP DEFAULT NOW()
            );
        `);
        console.log('✅ Users table ready');

        // Handyman profiles
        await client.query(`
            CREATE TABLE IF NOT EXISTS handyman_profiles (
                id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                specialties TEXT[],
                coverage_cities TEXT[],
                profile_photo TEXT,
                rating FLOAT DEFAULT 4.5,
                total_jobs INT DEFAULT 0,
                payout_methods JSONB DEFAULT '{}',
                is_active BOOLEAN DEFAULT TRUE,
                is_available BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT NOW(),
                updated_at TIMESTAMP DEFAULT NOW()
            );
        `);
        console.log('✅ Handyman profiles table ready');

        // Jobs table
        await client.query(`
            CREATE TABLE IF NOT EXISTS jobs (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                customer_id UUID REFERENCES users(id),
                handyman_id UUID REFERENCES handyman_profiles(id),
                service_type TEXT NOT NULL,
                description TEXT,
                photos TEXT[],
                location_address TEXT,
                location_city TEXT NOT NULL,
                location_lat DECIMAL(10,8),
                location_lng DECIMAL(11,8),
                customer_phone TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'in_progress', 'completed', 'cancelled')),
                final_amount DECIMAL(10,2),
                estimated_price DECIMAL(10,2),
                created_at TIMESTAMP DEFAULT NOW(),
                accepted_at TIMESTAMP,
                completed_at TIMESTAMP
            );
        `);
        console.log('✅ Jobs table ready');

        // SMS Audit Log
        await client.query(`
            CREATE TABLE IF NOT EXISTS sms_log (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                phone_number TEXT NOT NULL,
                message TEXT NOT NULL,
                status TEXT DEFAULT 'sent',
                job_id UUID REFERENCES jobs(id),
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);
        console.log('✅ SMS log table ready');

        // Notifications
        await client.query(`
            CREATE TABLE IF NOT EXISTS notifications (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID REFERENCES users(id),
                job_id UUID REFERENCES jobs(id),
                type TEXT NOT NULL,
                message TEXT,
                read BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT NOW()
            );
        `);
        console.log('✅ Notifications table ready');

        console.log('✅ Database schema initialized successfully!');
    } catch (error) {
        console.error('❌ Database initialization error:', error);
        throw error;
    } finally {
        client.release();
    }
}

export default pool;
