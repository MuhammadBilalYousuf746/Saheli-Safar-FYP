export const createCorsOptions = (env = process.env) => {
  const origins = (env.CORS_ORIGIN || "").split(",").map(origin => origin.trim()).filter(Boolean);
  // Expo web dev servers: the first app started gets 8081, the next 8082
  // (e.g. passenger and driver apps running together), then 8083.
  if (env.NODE_ENV === "development") origins.push("http://localhost:8081", "http://localhost:8082", "http://localhost:8083");
  return { origin: origins.length ? [...new Set(origins)] : false, credentials: false };
};
