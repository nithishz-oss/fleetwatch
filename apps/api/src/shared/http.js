/** The signed-in user attached to each authenticated request. */

/** Lets route handlers be async: rejected promises go to the error handler. */
export function asyncRoute(handler) {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

/** Returns the signed-in user; requireAuth runs first so it is always present. */
export function actorOf(req) {
  if (!req.actor) throw new Error('requireAuth middleware missing');
  return req.actor;
}

/** 201 Created with a Location header (REST convention). */
export function sendCreated(res, location, body) {
  res.status(201).location(location).json(body);
}
