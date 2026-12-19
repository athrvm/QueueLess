const mongoose = require('mongoose');

const queueSchema = new mongoose.Schema({
  organisation: { type: mongoose.Schema.Types.ObjectId, ref: 'Organisation', required: true, immutable: true },
  assignedStaff: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
  serviceRevision: { type: Number, default: 0, select: false },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 1000, default: '' },
  prefix: { type: String, required: true, trim: true, uppercase: true, match: /^[A-Z]{1,5}$/ },
  nextTokenNumber: { type: Number, default: 1, min: 1, required: true, validate: Number.isSafeInteger },
  status: { type: String, enum: ['active', 'paused', 'inactive'], default: 'active', required: true },
}, { timestamps: true });

queueSchema.index({ organisation: 1, prefix: 1 }, { unique: true });
queueSchema.index({ organisation: 1, createdAt: -1, _id: -1 });
queueSchema.index({ status: 1, name: 1, _id: 1 });
queueSchema.index({ organisation: 1, assignedStaff: 1, name: 1, _id: 1 });

module.exports = mongoose.model('Queue', queueSchema);
