import { callFunction } from './firebase';

export async function getClientBookingRestrictions(establishmentId) {
  const response = await callFunction('getClientBookingRestrictions', { establishmentId });
  return response?.data?.restrictions || [];
}

export async function setClientBookingRestriction(payload) {
  const response = await callFunction('setClientBookingRestriction', payload);
  return response?.data || {};
}
