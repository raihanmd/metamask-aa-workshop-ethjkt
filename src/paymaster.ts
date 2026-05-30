import "dotenv/config";
import { getOrCreateSmartAccount } from "./accounts/smartAccount";
import { getBundlerWithPaymaster } from "./config/bundler";

const RECIPIENT = "0x08Dc514b8bA9015a74972Da8bDa5027fD91943e1" as const;

const main = async () => {
  const smartAccount = await getOrCreateSmartAccount();

  console.log("💡 User does NOT need ETH for gas — dApp sponsors it!");
  console.log();

  const bundlerWithPaymaster = getBundlerWithPaymaster();

  const userOpHash = await bundlerWithPaymaster.sendUserOperation({
    account: smartAccount,
    calls: [{ to: RECIPIENT, value: 1n, data: "0x" }],

    maxFeePerGas: 2_000_000_000n,
    maxPriorityFeePerGas: 300_000_000n,
  });
  console.log("UserOp Hash:", userOpHash);

  const receipt = await bundlerWithPaymaster.waitForUserOperationReceipt({
    hash: userOpHash,
  });

  console.log("✅ Gasless User Operation confirmed!");
  console.log("Tx Hash:", receipt.receipt.transactionHash);
};

main().catch(console.error);
