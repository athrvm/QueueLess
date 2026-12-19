const mongoose = require('mongoose');

const organisationSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  slug: {
    type: String, required: true, unique: true, lowercase: true, trim: true,
    maxlength: 80, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  },
  description: { type: String, trim: true, maxlength: 1000 },
  address: { type: String, trim: true, maxlength: 300 },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

organisationSchema.index({ isActive: 1, name: 1, _id: 1 });

module.exports = mongoose.model('Organisation', organisationSchema);
