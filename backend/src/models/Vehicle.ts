import mongoose from 'mongoose';
import tenantScoped from '../tenancy/plugin.js';

export const FUEL_TYPES = ['Petrol', 'Diesel', 'Electric', 'Hybrid', 'CNG'];

const vehicleSchema = new mongoose.Schema(
  {
    registrationNumber: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    make: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
    year: { type: Number, required: true },
    color: { type: String, trim: true },
    fuelType: { type: String, enum: FUEL_TYPES, default: 'Petrol' },
    engineCapacity: { type: String, trim: true },
    vin: { type: String, uppercase: true, trim: true, sparse: true },
    odometerReading: { type: Number, default: 0 },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    serviceHistory: [{ type: mongoose.Schema.Types.ObjectId, ref: 'JobCard' }],
    lastServiceDate: { type: Date, default: null },
    totalServiceCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

vehicleSchema.index({ make: 1, model: 1 });

// Workshop-owned: every query is limited to the caller's workshop.
vehicleSchema.plugin(tenantScoped);
vehicleSchema.index({ tenantId: 1, registrationNumber: 1 }, { unique: true });

const Vehicle = mongoose.model('Vehicle', vehicleSchema);
export default Vehicle;