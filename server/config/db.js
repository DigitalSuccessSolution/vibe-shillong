import mongoose from 'mongoose'
import dns from 'dns'

// Fix Windows DNS SRV lookup for MongoDB Atlas
dns.setServers(['8.8.8.8', '8.8.4.4'])

/**
 * Pure database connector. Schema migrations and index syncs are executed
 * separately via `npm run migrate` (server/scripts/migrateDatabase.js).
 */
export const connectDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI
    if (!mongoUri || !mongoUri.trim()) {
      throw new Error('MONGO_URI environment variable is required and not configured.')
    }

    console.log('[MongoDB]: Connecting to database cluster...')
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 15000,
      socketTimeoutMS: 45000,
    })
    console.log(`[MongoDB Connected]: ${conn.connection.host}/${conn.connection.name}`)
  } catch (error) {
    console.error(`[MongoDB Connection Error]: ${error.message}`)
    process.exit(1)
  }
}
