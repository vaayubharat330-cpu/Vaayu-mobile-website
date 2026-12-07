// A customer rates the driver after a delivery: 1 to 5 stars, a few quick tags and an optional comment.
//
// Rules (the usual ones for ride and delivery apps):
//   - only the customer who booked the trip, only after it is DELIVERED, only within 7 days;
//   - one rating per trip. Sending the same rating again is accepted (a retry); a different one is refused;
//   - the driver's score is the running average of every rating they have received, shown to one decimal place;
//   - a rating of 1 or 2 is flagged for the support team to look at. The driver never sees who left it.
'use strict';

const RATING_WINDOW_MS = 7 * 86400000;
const COMMENT_MAX = 300;

const POSITIVE_TAGS = Object.freeze(['Polite', 'On time', 'Careful with parcel', 'Kept me updated']);
const NEGATIVE_TAGS = Object.freeze(['Late', 'Rude', 'Parcel not handled well', 'Did not follow the route']);
const ALLOWED_TAGS = Object.freeze([...POSITIVE_TAGS, ...NEGATIVE_TAGS]);

class RatingError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

function createDriverRatingService({ db }) {
  const inFlight = new Set();
  function cleanTags(tags) {
    if (tags === undefined || tags === null) return [];
    if (!Array.isArray(tags)) throw new RatingError('INVALID_TAGS', 'tags must be a list.');
    const out = [];
    for (const raw of tags) {
      const tag = String(raw || '').trim();
      if (!ALLOWED_TAGS.includes(tag)) throw new RatingError('INVALID_TAGS', `"${tag}" is not one of the allowed tags.`);
      if (!out.includes(tag)) out.push(tag);
    }
    return out;
  }

  function cleanComment(comment) {
    if (comment === undefined || comment === null) return '';
    const text = String(comment).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
    if (text.length > COMMENT_MAX) throw new RatingError('COMMENT_TOO_LONG', `Keep the comment under ${COMMENT_MAX} characters.`);
    return text;
  }

  /** Whether this trip can still be rated, and the rating already given (for the Delivered screen). */
  function statusFor(trip, now = Date.now()) {
    const doneAt = Date.parse((trip && (trip.completedAt || trip.deliveredAt)) || '');
    const open = Boolean(trip) && trip.status === 'DELIVERED' && !trip.customerRating && !(Number.isFinite(doneAt) && now - doneAt > RATING_WINDOW_MS);
    return { canRate: open, rating: trip && trip.customerRating ? trip.customerRating.rating : null };
  }

  async function rateDriver({ customerId, tripId, rating, tags, comment, now = Date.now() }) {
    const stars = Number(rating);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new RatingError('INVALID_RATING', 'rating must be a whole number from 1 to 5.');
    const cleanedTags = cleanTags(tags);
    const note = cleanComment(comment);
    if (!tripId) throw new RatingError('TRIP_REQUIRED', 'trip_id is required.');
    const trip = (db.getTrips ? db.getTrips() : []).find(t => t && String(t.id) === String(tripId));
    if (!trip || String(trip.customerId) !== String(customerId)) throw new RatingError('TRIP_NOT_FOUND', 'Trip not found.', 404);
    if (trip.status !== 'DELIVERED') throw new RatingError('TRIP_NOT_DELIVERED', 'You can rate the driver once the trip is delivered.', 409);
    const driverId = trip.driver && (trip.driver.id || trip.driver.userId);
    if (!driverId) throw new RatingError('NO_DRIVER', 'This trip has no driver to rate.', 409);

    if (trip.customerRating) {
      if (trip.customerRating.rating === stars) return { tripId, rating: stars, alreadyRated: true };
      throw new RatingError('ALREADY_RATED', `You already rated this trip ${trip.customerRating.rating} stars.`, 409);
    }
    const doneAt = Date.parse(trip.completedAt || trip.deliveredAt || '');
    if (Number.isFinite(doneAt) && now - doneAt > RATING_WINDOW_MS) throw new RatingError('RATING_WINDOW_CLOSED', 'Ratings can be added within 7 days of delivery.', 409);

    if (inFlight.has(String(tripId))) throw new RatingError('RATING_IN_PROGRESS', 'Your rating is already being saved.', 409);
    inFlight.add(String(tripId));
    try {
    const entry = { rating: stars, tags: cleanedTags, comment: note, at: new Date(now).toISOString(), needsReview: stars <= 2 };
    db.saveTrip({ ...trip, customerRating: entry });
    const drivers = db.getDrivers ? db.getDrivers() : [];
    const driver = drivers.find(d => d && (d.id === driverId || d.userId === driverId));
    if (driver && db.updateDriverProfile) {
      const count = Math.max(0, Number(driver.ratingCount) || 0);
      const current = Number(driver.rating);
      const base = Number.isFinite(current) && current > 0 && count > 0 ? current : 0;
      const nextCount = count + 1;
      const average = Math.round(((base * count + stars) / nextCount) * 10) / 10;
      db.updateDriverProfile(driver.id, { rating: average, ratingCount: nextCount });
    }
    return { tripId, rating: stars, alreadyRated: false };
    } finally { inFlight.delete(String(tripId)); }
  }

  return { rateDriver, statusFor, RATING_WINDOW_MS, COMMENT_MAX, POSITIVE_TAGS, NEGATIVE_TAGS, ALLOWED_TAGS };
}

module.exports = { createDriverRatingService, RatingError, ALLOWED_TAGS, POSITIVE_TAGS, NEGATIVE_TAGS };
