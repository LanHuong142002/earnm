import "dotenv/config";
import { createApp } from "./app.js";
import { createCloudinaryStore } from "./photos/cloudinary.js";
import { createTimerScheduler } from "./activity/scheduler.js";
import { flushActivity, nextActivityDueAt } from "./push/activity.js";
import { createExpoSender } from "./push/sender.js";
import { createWebPushSender } from "./push/webSender.js";
import { ConfigError, loadConfig } from "./config.js";
import { createPrismaClient } from "./db.js";

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig(process.env);
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const prisma = createPrismaClient(config.databaseUrl);
const pushSender = createExpoSender({ accessToken: config.expoAccessToken });
const webPushSender = config.webPush ? createWebPushSender(config.webPush) : null;
const now = () => new Date();
const app = createApp({
  prisma,
  now,
  trustProxy: config.trustProxy,
  webOrigins: config.webOrigins,
  internalSecret: config.internalSecret,
  inviteInstallUrl: config.inviteInstallUrl,
  inviteCodeKey: config.inviteCodeKey,
  photoStore: config.cloudinary ? createCloudinaryStore(config.cloudinary) : null,
  pushSender,
  webPushSender,
  webPushPublicKey: config.webPush?.publicKey ?? null,
  activityScheduler: pushSender
    ? createTimerScheduler(async () => {
        await flushActivity({ prisma, sender: pushSender, webSender: webPushSender, now: now() });
        return { nextDueAt: await nextActivityDueAt(prisma) };
      }, now)
    : null,
});

app.listen(config.port, () => {
  console.log(`api listening on http://localhost:${config.port}`);
});
