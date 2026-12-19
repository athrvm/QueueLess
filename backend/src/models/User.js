const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, required: true, enum: ['customer', 'admin', 'staff'] },
  organisation: { type: mongoose.Schema.Types.ObjectId, ref: 'Organisation', default: null },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

userSchema.index({ organisation: 1, role: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('User', userSchema);
