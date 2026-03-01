import axios from 'axios';
import dotenv from 'dotenv';
import pool from './db.js';
import { v4 as uuidv4 } from 'uuid';

dotenv.config();

const QUO_API_KEY = process.env.QUO_API_KEY;
const QUO_PHONE = process.env.QUO_PHONE_NUMBER;

// Quo API endpoint
const QUO_API_URL = 'https://api.sendquick.co/sms/send';

export async function sendSMS(phoneNumber, message) {
    try {
        console.log(`📱 Sending SMS to ${phoneNumber}...`);
        
        const response = await axios.post(QUO_API_URL, {
            api_key: QUO_API_KEY,
            to: phoneNumber,
            from: QUO_PHONE,
            message: message
        }, {
            headers: {
                'Content-Type': 'application/json'
            }
        });

        console.log('✅ SMS sent successfully:', response.data);
        
        // Log to database
        await pool.query(
            'INSERT INTO sms_log (id, phone_number, message, status) VALUES ($1, $2, $3, $4)',
            [uuidv4(), phoneNumber, message, 'sent']
        );

        return { success: true, message_id: response.data?.message_id };
    } catch (error) {
        console.error('❌ SMS error:', error.response?.data || error.message);
        
        // Log failed SMS
        await pool.query(
            'INSERT INTO sms_log (id, phone_number, message, status) VALUES ($1, $2, $3, $4)',
            [uuidv4(), phoneNumber, message, 'failed']
        );

        throw error;
    }
}

export async function notifyJobAccepted(customer) {
    const message = `HandyNest: Your service request has been accepted! A technician will contact you soon. -HandyNest`;
    return await sendSMS(customer.phone, message);
}

export async function notifyJobCompleted(customer, amount) {
    const message = `HandyNest: Your service is complete! Please pay $${amount} here: https://pay.handynest.us - Thank you! -HandyNest`;
    return await sendSMS(customer.phone, message);
}

export async function notifyHandymanNewJob(handyman, job) {
    const message = `HandyNest: New ${job.service_type} request in ${job.location_city}. Open app to view details! -HandyNest`;
    return await sendSMS(handyman.phone, message);
}
