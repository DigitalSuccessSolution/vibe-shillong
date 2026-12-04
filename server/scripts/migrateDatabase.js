import 'dotenv/config'
import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import dns from 'dns'
import mongoose from 'mongoose'

import Ticket from '../models/Ticket.js'
import Order from '../models/Order.js'
import Transaction from '../models/Transaction.js'
import Coupon from '../models/Coupon.js'
import Package from '../models/Package.js'

dns.setServers(['8.8.8.8', '8.8.4.4'])

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
dotenv.config({ path: path.join(__dirname, '..', '.env') })

async function deduplicateTickets(ticketsCol, transactionsCol, matchFilter, groupField) {
  const duplicates = await ticketsCol
    .aggregate([
      { $match: matchFilter },
      { $sort: { createdAt: 1 } },
      {
        $group: {
          _id: `$${groupField}`,
          count: { $sum: 1 },
          docs: {
            $push: {
              _id: '$_id',
              ticketId: '$ticketId',
              status: '$status',
            },
          },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray()

  for (const dup of duplicates) {
    const ticketIds = dup.docs.map((d) => d.ticketId).filter(Boolean)
    const primaryTx = ticketIds.length
      ? await transactionsCol.findOne({ ticketId: { $in: ticketIds } }, { projection: { ticketId: 1 } })
      : null

    const usedIdx = dup.docs.findIndex((d) => d.status === 'USED')
    const txIdx = primaryTx ? dup.docs.findIndex((d) => d.ticketId === primaryTx.ticketId) : -1
    const validIdx = dup.docs.findIndex((d) => d.status === 'VALID')
    const keepIndex = usedIdx >= 0 ? usedIdx : txIdx >= 0 ? txIdx : validIdx >= 0 ? validIdx : 0

    const keptDoc = dup.docs[keepIndex]
    const duplicateIdsToMark = dup.docs.filter((_, i) => i !== keepIndex).map((d) => d._id)

    if (duplicateIdsToMark.length > 0) {
      // Preserve customer audit history without deleting rows; clear conflicting index keys only
      await ticketsCol.updateMany(
        { _id: { $in: duplicateIdsToMark } },
        { $unset: { orderId: '', paymentId: '' } }
      )
      await ticketsCol.updateMany(
        { _id: { $in: duplicateIdsToMark }, status: 'VALID' },
        {
          $set: {
            status: 'CANCELLED',
            cancellationReason: `Legacy duplicate consolidated (active pass: ${keptDoc.ticketId})`,
            cancelledAt: new Date(),
          },
        }
      )
      console.log(
        `[Migration] Preserved & consolidated ${duplicateIdsToMark.length} duplicate record(s) for ${groupField}=${dup._id} (kept ${keptDoc.ticketId})`
      )
    }
  }
}

async function runMigration() {
  const mongoUri = process.env.MONGO_URI
  if (!mongoUri || !mongoUri.trim()) {
    throw new Error('MONGO_URI environment variable is missing in server/.env')
  }

  await mongoose.connect(mongoUri)
  console.log(`[Migration] Connected to ${mongoose.connection.host}/${mongoose.connection.name}`)

  const ticketsCol = mongoose.connection.db.collection('tickets')
  const transactionsCol = mongoose.connection.db.collection('transactions')
  let indexes = []
  try {
    indexes = await ticketsCol.indexes()
  } catch (err) {
    if (err.code !== 26 && err.codeName !== 'NamespaceNotFound') throw err
  }

  // Drop legacy non-unique conflicting indexes so strict partial unique indexes build cleanly
  for (const idx of indexes) {
    if (
      (idx.name === 'orderId_1' || idx.name === 'paymentId_1') &&
      (!idx.unique || !idx.partialFilterExpression)
    ) {
      await ticketsCol.dropIndex(idx.name)
      console.log(`[Migration] Dropped legacy non-unique index "${idx.name}"`)
    }
  }

  // Clean legacy placeholder paymentId values so partial unique indexes stay sparse & valid
  const clearedPlaceholders = await ticketsCol.updateMany(
    { paymentId: { $in: ['OFFLINE_OR_MANUAL', 'NONE', '', null] } },
    { $unset: { paymentId: '' } }
  )
  if (clearedPlaceholders.modifiedCount > 0) {
    console.log(`[Migration] Cleared placeholder paymentId on ${clearedPlaceholders.modifiedCount} legacy ticket(s).`)
  }

  await deduplicateTickets(ticketsCol, transactionsCol, { orderId: { $type: 'string', $gt: '' } }, 'orderId')
  await deduplicateTickets(ticketsCol, transactionsCol, { paymentId: { $type: 'string', $gt: '' } }, 'paymentId')

  await Promise.all([
    Ticket.syncIndexes(),
    Order.syncIndexes(),
    Transaction.syncIndexes(),
    Coupon.syncIndexes(),
    Package.syncIndexes(),
  ])

  console.log('[Migration] All collection indexes synchronized and unique constraints enforced.')
  await mongoose.disconnect()
}

runMigration()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[Migration Failed]:', err)
    process.exit(1)
  })
