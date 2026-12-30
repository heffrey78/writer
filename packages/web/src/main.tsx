import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { StableNavigate } from "./ui/navigate.tsx";
import { BrowserRouter, Route, Routes } from "react-router";
import { HistoryKeeper } from "./history.tsx";
import { AboutDialog } from "./about.tsx";
import { DictationSettingsDialog } from "./dictation/dictation-settings.tsx";
import { queryClient } from "./api.ts";
import { AppContextMenu } from "./context-menu.tsx";
import { PictureMenuHost } from "./pictures/picture-menu.tsx";
import { PictureViewer } from "./pictures/picture-viewer.tsx";
import { DesktopBridge } from "./desktop-bridge.tsx";
import { Reminders } from "./reminders/reminders.tsx";
import { FirstRunIdentity, IdentityDialog } from "./identity.tsx";
import { ConnectDialog } from "./github/connect.tsx";
import { PublishDialog } from "./github/publish.tsx";
import { GlobalCommands } from "./global-commands.tsx";
import { CommandPalette } from "./palette.tsx";
import { LibraryPage } from "./library/library-page.tsx";
import { registerModule } from "@writer/core";
import { MODULES } from "@writer/kinds";
import { registerWebModule, type WebModule } from "./modules.tsx";
import { plotlinesWeb } from "@writer/module-plotlines/web";
import { presenceWeb } from "@writer/module-presence/web";
import { storyTimeWeb } from "@writer/module-story-time/web";
import { offPageEventsWeb } from "@writer/module-off-page-events/web";
import { draftingBoardWeb } from "@writer/module-drafting-board/web";
import { dailyWeb } from "@writer/module-daily/web";
import { citationsWeb } from "@writer/module-citations/web";
import { moodBoardWeb } from "@writer/module-mood-board/web";
import { cookingWeb } from "@writer/module-cooking/web";
import { NovelPage } from "./novel/novel-page.tsx";
import { NotFound } from "./not-found.tsx";
import { DictatePage } from "./dictation/dictate-page.tsx";
import { PlacePage } from "./dictation/place-page.tsx";
import { DictateFromLauncher } from "./dictation/on-the-shelf.tsx";
import { SaveToWriterPage, ShareWatcher } from "./share/save-to-writer.tsx";
import { PhoneReminders } from "./reminders/phone-reminders-watch.tsx";
import { onAndroid } from "./platform.ts";
import { apply } from "./theme.ts";
import { ThemePicker } from "./theme-picker.tsx";
import { ErrorBoundary } from "./ui/error-boundary.tsx";
import "./styles.css";
import "./fonts/fonts.css";

apply();

// The modules the app ships (D14), from packages/modules. Their core halves' declarations come with the
// book's kind, from the server; they're registered here too, for what the base reads through them in
// the browser (a piece's facts, the story clock). Then their web halves.
for (const module of MODULES) registerModule(module);
const WEB_MODULES: readonly WebModule[] = [plotlinesWeb, presenceWeb, storyTimeWeb, offPageEventsWeb, draftingBoardWeb, dailyWeb, citationsWeb, moodBoardWeb, cookingWeb];
for (const module of WEB_MODULES) registerWebModule(module);

// The graph benchmark (heffrey78/gh-writer#68), loaded only when visited.
const GraphBench = lazy(() => import("./graph/graph-bench.tsx").then((m) => ({ default: m.GraphBench })));

// The engine in the page (#51, D16): in the Android app, whose webview serves the page itself from
// tauri.localhost (#52); or where a server that only bridges to its ports says so (writer serve
// --engine-in-page). Started, and in control of the page's requests, before anything asks it a thing.
const engine = document.querySelector<HTMLMetaElement>('meta[name="writer-engine"]')?.content;
const ready = engine
  ? import("./engine/in-page.ts").then((m) => m.startEngine(m.bridgeChannel(engine)))
  : onAndroid
    ? import("./engine/in-page.ts").then((m) => m.startEngine(...m.tauriHost()))
    : Promise.resolve();
if (onAndroid) void import("./android-back.ts").then((m) => m.handleBack());

void ready.then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <StableNavigate>
          <AppContextMenu>
            <HistoryKeeper />
            <GlobalCommands />
            <CommandPalette />
            <ConnectDialog />
            <PublishDialog />
            <AboutDialog />
            <IdentityDialog />
            <DictationSettingsDialog />
            <ThemePicker />
            <FirstRunIdentity />
            <DesktopBridge />
            <Reminders />
            <ShareWatcher />
            {onAndroid && <PhoneReminders />}
            <DictateFromLauncher />
            <PictureMenuHost />
            <PictureViewer />
            <ErrorBoundary what="this page">
              <Routes>
                <Route path="/" element={<LibraryPage />} />
                <Route
                  path="/bench/graph"
                  element={
                    <Suspense>
                      <GraphBench />
                    </Suspense>
                  }
                />
                <Route path="/share" element={<SaveToWriterPage />} />
                <Route path="/dictate" element={<DictatePage />} />
                <Route path="/dictate/:id" element={<DictatePage />} />
                <Route path="/dictate/:id/place" element={<PlacePage />} />
                <Route path="/novels/:novelId/*" element={<NovelPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </ErrorBoundary>
          </AppContextMenu>
          </StableNavigate>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  ),
);
