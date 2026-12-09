import { serve } from "inngest/next";
import { inngest, functions } from "@/lib/inngest";
import { sourceDaily } from "@/inngest/functions/source-daily";
import { enrichOnSourced } from "@/inngest/functions/enrich-on-sourced";
import { outreachOnTiered } from "@/inngest/functions/outreach-on-tiered";
import { repliesWebhook } from "@/inngest/functions/replies-webhook";
import { onboardTally } from "@/inngest/functions/onboard-tally";
import { fulfillPoll } from "@/inngest/functions/fulfill-poll";
import { activationCheck } from "@/inngest/functions/activation-check";
import { complianceOnPosted } from "@/inngest/functions/compliance-on-posted";
import { modelOnDecision } from "@/inngest/functions/model-on-decision";
import { keyAttributeOrder, keyLoungePublish } from "@/inngest/functions/key-attribution";
import { keyQuarterAlertCheck, keyQuarterAlertSend } from "@/inngest/functions/key-quarter-alert";
import { keyUseItOrLoseIt } from "@/inngest/functions/key-use-it-or-lose-it";

export const runtime = "nodejs";

// Public endpoint (allowlisted in middleware); signature-verified via
// INNGEST_SIGNING_KEY in production. Serves the original sync jobs plus the
// nine PULSE campaign functions.
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    ...functions,
    sourceDaily,
    enrichOnSourced,
    outreachOnTiered,
    repliesWebhook,
    onboardTally,
    fulfillPoll,
    activationCheck,
    complianceOnPosted,
    modelOnDecision,
    // THE KEY (creator army)
    keyAttributeOrder,
    keyLoungePublish,
    keyQuarterAlertCheck,
    keyQuarterAlertSend,
    keyUseItOrLoseIt,
  ],
});
