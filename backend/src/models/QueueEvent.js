const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema({
  queue: { type: mongoose.Schema.Types.ObjectId, ref: 'Queue', required: true, immutable: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'QueueEntry', required: true, immutable: true },
  organisation: { type: mongoose.Schema.Types.ObjectId, ref: 'Organisation', required: true, immutable: true },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  action: { type: String, enum: ['called', 'completed', 'skipped'], required: true, immutable: true },
  timestamp: { type: Date, required: true, immutable: true },
});

eventSchema.index({ entry: 1, action: 1 }, { unique: true });
eventSchema.index({ queue: 1, timestamp: -1, _id: -1 });

module.exports = mongoose.model('QueueEvent', eventSchema);
