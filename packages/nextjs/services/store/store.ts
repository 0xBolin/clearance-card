import { create } from "zustand";
import scaffoldConfig from "~~/scaffold.config";
import { ChainWithAttributes, NETWORKS_EXTRA_DATA } from "~~/utils/scaffold-eth";

/**
 * Zustand Store
 *
 * You can add global state to the app using this useGlobalState, to get & set
 * values from anywhere in the app.
 *
 * Think about it as a global useState.
 */

type GlobalState = {
  targetNetwork: ChainWithAttributes;
  setTargetNetwork: (newTargetNetwork: ChainWithAttributes) => void;
};

const defaultChainId = Number(process.env.NEXT_PUBLIC_DEFAULT_CHAIN_ID);
const defaultNetwork =
  scaffoldConfig.targetNetworks.find(network => network.id === defaultChainId) ?? scaffoldConfig.targetNetworks[0];

export const useGlobalState = create<GlobalState>(set => ({
  targetNetwork: {
    ...defaultNetwork,
    ...NETWORKS_EXTRA_DATA[defaultNetwork.id],
  },
  setTargetNetwork: (newTargetNetwork: ChainWithAttributes) => set(() => ({ targetNetwork: newTargetNetwork })),
}));
