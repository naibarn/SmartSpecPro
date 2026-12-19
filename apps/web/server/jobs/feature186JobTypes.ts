/**
 * Node-side job types that are executed by the PostgreSQL-pull worker.
 *
 * Keep this list server-owned. A job payload may describe data, but it must
 * never be allowed to select an executor or transport at runtime.
 */
export const POSTGRES_NODE_JOB_TYPES = new Set([
  "webhook.dispatch",
  "emergency.report.intake",
  "emergency.evidence.retention",
  "webhook.api_delivery",
  "embedding.generate",
  "llm.inference_settlement_reconcile",
  "llm.inference_settlement_sweep",
  "capacity.assessment",
  "geo.source.refresh",
  "intelligence.research.execute",
  "research_notes.summarize",
  "mini_app_factory.stage",
  "mini_app_factory.run_anchor",
  "mini_app_factory.recovery_sweep",
  "spec224.verification.full",
  "developer.fast_lane",
  "channel.delivery",
  "channel.webhook_ingest",
  "automation.execute",
  "auto-team.recovery.scan",
  "auto-team.recovery.evaluate",
  "workspace.authority.audit",
  "workspace.authority.safe_action",
  "database.backup",
  "database.backup.maintenance",
  "worker.heartbeat_retention",
  "spec224.runner_input_retention",
  "library.trash_purge",
  "library.rag_projection_sync",
  "storyboard.skill.run",
  "skill.execute",
  "scheduled.skill.execute",
  "notification.escalation",
  "notification.digest",
  "notification.retention",
  "notification.webhook_delivery",
  "gdrive.edit_session_cleanup",
  "memory.archive_cleanup",
  "memory.chunk_cleanup",
  "memory.embedding_reconciliation",
  "memory.eviction",
  "vertical_drama.character_prompt",
  "vertical_drama.draft_composition",
  "vertical_drama.draft_quality_qc",
  "vertical_drama.episode_stage",
  "vertical_drama.interactive",
  "vertical_drama.speaker_people_detection",
  "vertical_drama.shot_prompt",
  "vertical_drama.shot_video_prompt",
  "vertical_drama.story",
  "marketplace.auto_review.execute",
  "marketplace.product_caption_variants",
  "marketplace_capture.image_mirror",
  "social.facebook.reels.compose",
  "compliance.media.scan",
  "social.facebook.reels.publish",
  "social.facebook.reels.reconcile_sweep",
  "social.facebook.reels.reconcile_post",
  "social.facebook.photo.publish",
  "social.facebook.auto_review.affiliate_comment",
  "social.upload_post.schedule_sweep",
  "social.upload_post.publish",
  "social.analytics.sync",
  "social.analytics.daily_sweep",
  "social.analytics.age_checkpoint_sweep",
  "social.analytics.age_checkpoint_sync",
  "social.growth.daily_sweep",
  "social.growth.page_automation",
  "vertical_drama.book.compose",
  "vertical_drama.book.cover",
  "vertical_drama.book.export",
  "media.deferred_retry",
  "video.intelligence",
  "video.composition_scan",
  "content_protection.verify",
  "computer_use.browser",
  // Staging deployment authority is still enforced by the registered
  // executor's exact owner grant, target, artifact and rollback checks.
  "cloudflare.staging.deploy",
  // Existing Staging database lease renewal is an owner-authorized,
  // canonical provider operation. The registered executor revalidates its
  // grant and resource binding before performing the renewal.
  "cloudflare.staging.private_database.renew_lease",
  "cloudflare.staging.http.image.provision",
  "cloudflare.production.deploy",
  // Production Queue preparation is a narrowly scoped, canonical provider
  // operation. Its executor revalidates the exact saved target and job lease;
  // it cannot bind a Worker or change traffic.
  "cloudflare.production.queue.provision",
  // Production database provisioning is a grant-bound canonical operation.
  // The executor revalidates the encrypted grant and exact job lease before
  // creating VPC/Hyperdrive resources.
  "cloudflare.production.database.provision",
  // Isolated metadata-only Worker/Container setup. Owner canonical admission,
  // immutable images, lease and expiry are checked before each provider write.
  "cloudflare.production.native.prepare",
  // Existing Candidate-only role/bindings and bounded tests. Separate Owner
  // intent, encrypted checkpoints and fenced executor; no traffic activation.
  "cloudflare.production.native.runtime.verify",
  // Feature 195 is the sole durable execution authority for the
  // provider-neutral external-agent handoff. Provider selection remains in
  // the governed job manifest; it must not create a second queue or worker.
  "external_agent_task",
  // Codex CLI image generation is admitted here and executed by the registered
  // Codex media image executor on the canonical Node worker.
  "codex_media_image_generation",
]);

export function isPostgresNodeJobType(jobType: string): boolean {
  return POSTGRES_NODE_JOB_TYPES.has(jobType);
}
