import { currentLanguage } from "./lib/i18n";
import { readTexts } from "./lib/languages";
import "./index.css";

/**
 * The language first, then the app (start.tsx): some texts are read as modules load. Without its
 * file, the app speaks English.
 */
void readTexts(currentLanguage())
  .catch(() => undefined)
  .then(() => import("./start"));
