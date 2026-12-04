import { createZotWeaveController } from "./controller.js";
import { en, NS, zh } from "./locales.js";
import { ensureStyles } from "./styles.js";
import { ZotWeaveCard } from "./ZotWeaveCard.jsx";

export const inject = ["slots", "locale", "connection", "remote", "configForms"];

export function apply(ctx) {
  ctx.effect(() => ensureStyles(), "dsh-zotweave: stylesheet");
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-zotweave: dictionaries");

  const controller = createZotWeaveController(ctx);
  ctx.slots.inject("plugins.bundle.config", () =>
    ctx.slots.register(
      {
        name: "plugins.bundle.config",
        key: "dsh-zotweave",
        locale: NS,
        inject: () => controller.face(),
      },
      ZotWeaveCard
    )
  );
}
