import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { typeCommasAsPoints } from "@xian-tech/client";
import { enableWalletConnect, ToastProvider, WalletProvider } from "@xian-tech/web-kit";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { WALLET_DOCS } from "./components/Shell";
import { getClient } from "./lib/chain";
import { routes } from "./pages";
import "./styles/base.css";
import "./styles/pages.css";

// The project ID is public. An empty VITE_WALLETCONNECT_PROJECT_ID leaves only the browser extension.
enableWalletConnect({
  projectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? "5b4c41698ebed6e52ba745b9111eada9",
  name: "Xian DAO",
  description: "Shared funds, moved by vote",
  network: getClient,
  walletUrl: WALLET_DOCS
});

typeCommasAsPoints(document);

const router = createBrowserRouter(routes);
const queries = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 3_000 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <ToastProvider>
        <WalletProvider>
          <RouterProvider router={router} />
        </WalletProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>
);
