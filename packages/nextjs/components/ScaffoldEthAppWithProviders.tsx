"use client";

import { RainbowKitProvider, darkTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppProgressBar as ProgressBar } from "next-nprogress-bar";
import { Toaster } from "react-hot-toast";
import { WagmiProvider } from "wagmi";
import { Footer } from "~~/components/Footer";
import { Header } from "~~/components/Header";
import { BlockieAvatar } from "~~/components/scaffold-eth";
import { wagmiConfig } from "~~/services/web3/wagmiConfig";

const ScaffoldEthApp = ({ children }: { children: React.ReactNode }) => {
  return (
    <>
      <div className={`flex flex-col min-h-screen `}>
        <Header />
        <main className="relative flex flex-col flex-1">{children}</main>
        <Footer />
      </div>
      <Toaster />
    </>
  );
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

const baseWalletTheme = darkTheme({
  accentColor: "#F0B90B",
  accentColorForeground: "#0B0E11",
  borderRadius: "medium",
  fontStack: "system",
});

const walletTheme = {
  ...baseWalletTheme,
  colors: {
    ...baseWalletTheme.colors,
    modalBackground: "#161a1e",
    modalText: "#ffffff",
    modalBorder: "rgba(255, 255, 255, 0.08)",
    closeButton: "#ffffff",
    generalBorder: "rgba(255, 255, 255, 0.08)",
    connectButtonBackground: "#161a1e",
  },
  radii: {
    ...baseWalletTheme.radii,
    modal: "16px",
    modalMobile: "16px",
  },
};

export const ScaffoldEthAppWithProviders = ({ children }: { children: React.ReactNode }) => {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider avatar={BlockieAvatar} theme={walletTheme}>
          <ProgressBar height="3px" color="#F0B90B" />
          <ScaffoldEthApp>{children}</ScaffoldEthApp>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
};
