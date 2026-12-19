const mongoose = require('mongoose');

const entrySchema = new mongoose.Schema({
  queue: { type: mongoose.Schema.Types.ObjectId, ref: 'Queue', required: true, immutable: true },
  organisation: { type: mongoose.Schema.Types.ObjectId, ref: 'Organisation', required: true, immutable: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  tokenNumber: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  tokenPrefix: { type: String, required: true, match: /^[A-Z]{1,5}$/, immutable: true },
  status: { type: String, enum: ['waiting', 'called', 'completed', 'skipped', 'cancelled'], default: 'waiting' },
  joinedAt: { type: Date, default: Date.now, immutable: true },
  calledAt: Date,
  completedAt: Date,
  skippedAt: Date,
  cancelledAt: Date,
}, { timestamps: true });

entrySchema.index({ queue: 1, tokenNumber: 1 }, { unique: true });
entrySchema.index({ queue: 1, customer: 1 }, {
  unique: true, partialFilterExpression: { status: { $in: ['waiting', 'called'] } },
});
entrySchema.index({ queue: 1 }, { unique: true, partialFilterExpression: { status: 'called' } });
entrySchema.index({ queue: 1, status: 1, tokenNumber: 1 });
entrySchema.index({ customer: 1, joinedAt: -1, _id: -1 });

module.exports = mongoose.model('QueueEntry', entrySchema);
