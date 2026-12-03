// Server & Remote Access
pref("extensions.zotweave.enabled", true);
pref("extensions.zotweave.port", 23121);
pref("extensions.zotweave.allowRemote", false);
pref("extensions.zotweave.requireAuthForRemote", true);
pref("extensions.zotweave.mode", "readwrite");
pref("extensions.zotweave.allowTrash", false);
pref("extensions.zotweave.authToken", "");
pref("extensions.zotweave.debug", false);

// Content & Token Budget Presets
pref("extensions.zotweave.contentPreset", "standard");
pref("extensions.zotweave.maxContentChars", 12000);
pref("extensions.zotweave.defaultSearchLimit", 15);
pref("extensions.zotweave.maxAttachments", 10);
pref("extensions.zotweave.maxNotes", 10);
pref("extensions.zotweave.maxAnnotations", 50);
pref("extensions.zotweave.includeWebpageSnapshots", false);
pref("extensions.zotweave.includeMetadata", true);
pref("extensions.zotweave.compressWhitespace", true);

// Semantic Search & Universal Embedding API
pref("extensions.zotweave.semanticEnabled", false);
pref("extensions.zotweave.embeddingBaseUrl", "http://127.0.0.1:11434/v1");
pref("extensions.zotweave.embeddingApiKey", "");
pref("extensions.zotweave.embeddingModel", "bge-m3");
pref("extensions.zotweave.embeddingDimensions", 0);
pref("extensions.zotweave.embeddingTimeoutSec", 30);
pref("extensions.zotweave.embeddingBatchSize", 16);
pref("extensions.zotweave.rateLimitRpm", 0);
pref("extensions.zotweave.rateLimitTpm", 0);
pref("extensions.zotweave.costPerMillionTokens", "0");

// Vector Index & Auto-Update
pref("extensions.zotweave.autoUpdateIndex", true);
pref("extensions.zotweave.indexChunkChars", 1200);
pref("extensions.zotweave.indexChunkOverlap", 150);
pref("extensions.zotweave.indexMaxChunksPerItem", 50);
pref("extensions.zotweave.indexDbPath", "");
pref("extensions.zotweave.hybridSearchDefault", true);
