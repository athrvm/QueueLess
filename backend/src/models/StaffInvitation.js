const mongoose = require('mongoose');

const invitationSchema = new mongoose.Schema({
  organisation: { type: mongoose.Schema.Types.ObjectId, ref: 'Organisation', required: true },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  tokenHash: { type: String, required: true, unique: true, select: false, match: /^[a-f0-9]{64}$/ },
  expiresAt: { type: Date, required: true },
  status: {
    type: String, required: true, default: 'pending',
    enum: ['pending', 'accepted', 'revoked', 'expired'],
  },
}, { timestamps: true });

// Terminal invitations remain available for history without preventing a replacement.
invitationSchema.index({ organisation: 1, email: 1 }, {
  unique: true, partialFilterExpression: { status: 'pending' },
});
invitationSchema.index({ organisation: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model('StaffInvitation', invitationSchema);
