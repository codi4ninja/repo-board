import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import App from "./App";
import { ActionTooltip } from "./ActionTooltip";
import "./style.css";
import "./dark.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: true } },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <footer className="app-footer">
        <span>with</span>
        <Heart className="app-footer-heart" size={14} fill="currentColor" role="img" aria-label="love" />
        <span>by</span>
        <a href="https://codi.ninja/" target="_blank" rel="noreferrer"><span>codi</span><span>ninja</span></a>
      </footer>
      <ActionTooltip />
    </QueryClientProvider>
  </React.StrictMode>,
);
