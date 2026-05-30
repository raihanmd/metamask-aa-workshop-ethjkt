import "dotenv/config";
import { createWalletClient, http, parseEther } from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";

const pk = process?.env.PRIVATE_KEY!;
const account = privateKeyToAccount(pk as `0x${string}`);
const smartAccount = "0x5a0ad6fe9c968f02B56DA67047Bff4f3922a0386";

const client = createWalletClient({
  account,
  chain: sepolia,
  transport: http(),
});
console.log("Mengirim 0.05 ETH ke smart account...");
const hash = await client.sendTransaction({
  to: smartAccount,
  value: parseEther("0.05"),
});
console.log("Tx:", hash);
