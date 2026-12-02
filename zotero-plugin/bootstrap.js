/* global Zotero, Services, ChromeUtils */

var zotweaveRootURI = null;

function install() {}

function uninstall() {}

async function startup({ id, version, rootURI }) {
  zotweaveRootURI = rootURI;
  const globalThisRef = typeof globalThis !== "undefined" ? globalThis : this;
  globalThisRef.__ZOTWEAVE_BOOT__ = { id, version, rootURI };

  // Load default preferences if available
  try {
    Services.scriptloader.loadSubScript(rootURI + "prefs.js", {
      pref(key, value) {
        const defaults = Services.prefs.getDefaultBranch("");
        if (typeof value === "boolean") {
          defaults.setBoolPref(key, value);
        } else if (typeof value === "number") {
          defaults.setIntPref(key, value);
        } else if (typeof value === "string") {
          defaults.setStringPref(key, value);
        }
      },
    });
  } catch (err) {
    if (typeof Zotero !== "undefined" && Zotero.logError) {
      Zotero.logError(err);
    }
  }

  Services.scriptloader.loadSubScript(rootURI + "content/zotweave.js");

  if (typeof Zotero !== "undefined" && Zotero.ZotWeave) {
    await Zotero.ZotWeave.startup({ id, version, rootURI });
  }
}

function onMainWindowLoad({ window }) {
  if (typeof Zotero !== "undefined" && Zotero.ZotWeave) {
    Zotero.ZotWeave.onMainWindowLoad(window);
  }
}

function onMainWindowUnload({ window }) {
  if (typeof Zotero !== "undefined" && Zotero.ZotWeave) {
    Zotero.ZotWeave.onMainWindowUnload(window);
  }
}

async function shutdown() {
  if (typeof Zotero !== "undefined" && Zotero.ZotWeave) {
    await Zotero.ZotWeave.shutdown();
    delete Zotero.ZotWeave;
  }
  zotweaveRootURI = null;
}
