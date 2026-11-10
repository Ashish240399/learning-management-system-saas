import "server-only";
import { MongoClient } from "mongodb";

const globalMongo = globalThis as typeof globalThis & {
  __campuslyMongoClient?: Promise<MongoClient>;
};

function positiveIntegerSetting(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/** Reuse one MongoDB connection pool across requests and Next.js dev reloads. */
export async function getMongoClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured.");

  globalMongo.__campuslyMongoClient ??= new MongoClient(uri, {
    ignoreUndefined: true,
    // This limit is per application instance; tune it with deployment
    // instance count and the MongoDB cluster's connection capacity.
    maxPoolSize: positiveIntegerSetting("MONGODB_MAX_POOL_SIZE", 100),
    waitQueueTimeoutMS: positiveIntegerSetting("MONGODB_WAIT_QUEUE_TIMEOUT_MS", 10_000),
    serverSelectionTimeoutMS: 10_000,
  }).connect();

  return globalMongo.__campuslyMongoClient;
}

export async function getMongoDatabase() {
  const databaseName = process.env.MONGODB_DATABASE;
  if (!databaseName) throw new Error("MONGODB_DATABASE is not configured.");
  return (await getMongoClient()).db(databaseName);
}
