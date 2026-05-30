import "dotenv/config";
import { parseEther, parseUnits, encodeFunctionData } from "viem";
import { getOrCreateSmartAccount } from "./accounts/smartAccount";
import { bundlerClient, getGasPrice } from "./config/bundler";

const TOKEN_ADDRESS =
  "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as `0x${string}`;
const SPENDER_ADDRESS =
  "0x5a0ad6fe9c968f02B56DA67047Bff4f3922a0386" as `0x${string}`;
const RECIPIENT = "0x08Dc514b8bA9015a74972Da8bDa5027fD91943e1" as const;

const ERC20_APPROVE_ABI = [
  {
    name: "approve",
    type: "function" as const,
    inputs: [
      { name: "spender", type: "address" as const },
      { name: "amount", type: "uint256" as const },
    ],
    outputs: [{ name: "", type: "bool" as const }],
  },
];

const main = async () => {
  const smartAccount = await getOrCreateSmartAccount();
  const gasPrice = await getGasPrice();

  const calls = [
    {
      to: TOKEN_ADDRESS,
      data: encodeFunctionData({
        abi: ERC20_APPROVE_ABI,
        functionName: "approve",
        args: [SPENDER_ADDRESS, parseUnits("100", 18)],
      }),
    },
    {
      to: RECIPIENT,
      value: parseEther("0.001"),
      data: "0x" as const,
    },
  ];

  const userOpHash = await bundlerClient.sendUserOperation({
    account: smartAccount,
    calls,
    ...gasPrice,
  });

  console.log("UserOp Hash:", userOpHash);

  const receipt = await bundlerClient.waitForUserOperationReceipt({
    hash: userOpHash,
  });

  console.log("✅ Batch User Operation confirmed!");
  console.log("Tx Hash:", receipt.receipt.transactionHash);
};

main().catch(console.error);
