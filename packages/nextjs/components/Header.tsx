"use client";

import Image from "next/image";
import Link from "next/link";
import { hardhat } from "viem/chains";
import styles from "~~/app/_components/product.module.css";
import { FaucetButton, RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";
import { useTargetNetwork } from "~~/hooks/scaffold-eth";

/**
 * Site header: wordmark, network, and connect.
 */
export const Header = () => {
  const { targetNetwork } = useTargetNetwork();
  const isLocalNetwork = targetNetwork.id === hardhat.id;

  return (
    <header className={`${styles.bar} product-root`}>
      <Link href="/" className={styles.wordmark}>
        <Image src="/clearance-card-logo.svg" alt="" width={32} height={32} unoptimized className={styles.logo} />
        Clearance Card
      </Link>
      <div className={styles.barEnd}>
        <span className={styles.network}>{targetNetwork.name}</span>
        <RainbowKitCustomConnectButton />
        {isLocalNetwork && <FaucetButton />}
      </div>
    </header>
  );
};
