import "dotenv/config";
import {
  Implementation,
  toMetaMaskSmartAccount,
  createDelegation,
  ExecutionMode,
  ScopeType,
} from "@metamask/smart-accounts-kit";
import {
  createCaveatBuilder,
  encodeDelegations,
  encodeExecutionCalldata,
} from "@metamask/smart-accounts-kit/utils";
import { DelegationManager } from "@metamask/delegation-abis";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { parseEther, encodeFunctionData, formatEther } from "viem";
import { publicClient } from "../config/client";
import { getBundlerWithPaymaster, getGasPrice } from "../config/bundler";
import { getOrCreateSmartAccount } from "../accounts/smartAccount";

const RECIPIENT = "0x08Dc514b8bA9015a74972Da8bDa5027fD91943e1" as const;

const FUND_ALICE_AMOUNT = parseEther("0.001");
const SEND_TO_RECIPIENT_AMOUNT = parseEther("0.0001");

const logBalance = async (label: string, address: `0x${string}`) => {
  const balance = await publicClient.getBalance({ address });
  console.log(`${label}: ${formatEther(balance)} ETH`);
  return balance;
};

const main = async () => {
  const bundlerWithPaymaster = getBundlerWithPaymaster();

  /**
   * 1. Create random Alice smart account.
   * Alice = delegator / owner of funds.
   */
  const aliceKey = generatePrivateKey();
  const aliceEOA = privateKeyToAccount(aliceKey);

  const aliceSmartAccount = await toMetaMaskSmartAccount({
    client: publicClient,
    implementation: Implementation.Hybrid,
    deployParams: [aliceEOA.address, [], [], []],
    deploySalt: "0x",
    signer: { account: aliceEOA },
  });

  console.log("Alice EOA:", aliceEOA.address);
  console.log("Alice Smart Account:", aliceSmartAccount.address);
  await logBalance("Alice balance before deploy", aliceSmartAccount.address);

  /**
   * 2. Deploy Alice smart account first.
   * This fixes InvalidEOASignature / 0x3db6791c issue
   * when DelegationManager tries to validate Alice's delegation.
   *
   * This UserOp is sponsored by paymaster.
   * Value = 0, so Alice does not need ETH for this deploy step.
   */
  console.log("\nDeploying Alice smart account...");

  const deployAliceUserOpHash = await bundlerWithPaymaster.sendUserOperation({
    account: aliceSmartAccount,
    calls: [
      {
        to: RECIPIENT,
        value: 0n,
        data: "0x",
      },
    ],
    ...(await getGasPrice()),
  });

  console.log("Deploy Alice UserOp Hash:", deployAliceUserOpHash);

  const deployAliceReceipt =
    await bundlerWithPaymaster.waitForUserOperationReceipt({
      hash: deployAliceUserOpHash,
    });

  console.log("✅ Alice deployed");
  console.log("Deploy Alice Tx:", deployAliceReceipt.receipt.transactionHash);

  /**
   * 3. Fund Alice from your existing smart account.
   * Paymaster sponsors gas.
   * But FUND_ALICE_AMOUNT comes from your funder smart account balance.
   */
  const funderSmartAccount = await getOrCreateSmartAccount();

  console.log("\nFunder Smart Account:", funderSmartAccount.address);
  const funderBalance = await logBalance(
    "Funder balance",
    funderSmartAccount.address,
  );

  if (funderBalance < FUND_ALICE_AMOUNT) {
    throw new Error(
      `Funder smart account balance kurang. Need ${formatEther(
        FUND_ALICE_AMOUNT,
      )} ETH, current ${formatEther(funderBalance)} ETH`,
    );
  }

  console.log("Funding Alice...");

  const fundAliceUserOpHash = await bundlerWithPaymaster.sendUserOperation({
    account: funderSmartAccount,
    calls: [
      {
        to: aliceSmartAccount.address,
        value: FUND_ALICE_AMOUNT,
        data: "0x",
      },
    ],
    ...(await getGasPrice()),
  });

  console.log("Fund Alice UserOp Hash:", fundAliceUserOpHash);

  const fundAliceReceipt =
    await bundlerWithPaymaster.waitForUserOperationReceipt({
      hash: fundAliceUserOpHash,
    });

  console.log("✅ Alice funded");
  console.log("Fund Alice Tx:", fundAliceReceipt.receipt.transactionHash);
  await logBalance("Alice balance after funding", aliceSmartAccount.address);

  /**
   * 4. Create random Bob smart account.
   * Bob = delegate / executor.
   */
  const bobKey = generatePrivateKey();
  const bobEOA = privateKeyToAccount(bobKey);

  const bobSmartAccount = await toMetaMaskSmartAccount({
    client: publicClient,
    implementation: Implementation.Hybrid,
    deployParams: [bobEOA.address, [], [], []],
    deploySalt: "0x",
    signer: { account: bobEOA },
  });

  console.log("\nBob EOA:", bobEOA.address);
  console.log("Bob Smart Account:", bobSmartAccount.address);

  /**
   * 5. Alice creates delegation for Bob.
   * Permission:
   * - Bob can transfer native token from Alice.
   * - Max amount: 0.0001 ETH.
   * - Only to RECIPIENT.
   */
  const env = aliceSmartAccount.environment;
  const caveatBuilder = createCaveatBuilder(env);

  const delegation = createDelegation({
    environment: env,
    from: aliceSmartAccount.address,
    to: bobSmartAccount.address,
    scope: {
      type: ScopeType.NativeTokenTransferAmount,
      maxAmount: SEND_TO_RECIPIENT_AMOUNT,
    },
    caveats: caveatBuilder
      .addCaveat("allowedTargets", {
        targets: [RECIPIENT],
      })
      .build(),
  });

  console.log("\nDelegation created");
  console.log("From Alice:", aliceSmartAccount.address);
  console.log("To Bob:", bobSmartAccount.address);
  console.log("Allowed recipient:", RECIPIENT);
  console.log(
    "Max native transfer:",
    formatEther(SEND_TO_RECIPIENT_AMOUNT),
    "ETH",
  );

  /**
   * 6. Alice signs delegation off-chain.
   */
  const signature = await aliceSmartAccount.signDelegation({ delegation });
  const signedDelegation = { ...delegation, signature };

  console.log("✅ Delegation signed by Alice");

  /**
   * 7. Bob redeems delegation.
   * This will call DelegationManager.
   * DelegationManager validates Alice's permission,
   * then triggers Alice smart account execution.
   */
  const recipientBefore = await publicClient.getBalance({
    address: RECIPIENT,
  });

  const aliceBeforeRedeem = await publicClient.getBalance({
    address: aliceSmartAccount.address,
  });

  const permissionContext = encodeDelegations([signedDelegation]);
  const mode = ExecutionMode.SingleDefault;

  const executionCalldata = encodeExecutionCalldata([
    {
      target: RECIPIENT,
      value: SEND_TO_RECIPIENT_AMOUNT,
      callData: "0x",
    },
  ]);

  const redeemCalldata = encodeFunctionData({
    abi: DelegationManager,
    functionName: "redeemDelegations",
    args: [[permissionContext], [mode], [executionCalldata]],
  });

  console.log("\nBob redeems delegation...");

  const delegationManagerAddress = env.DelegationManager;

  const redeemUserOpHash = await bundlerWithPaymaster.sendUserOperation({
    account: bobSmartAccount,
    calls: [
      {
        to: delegationManagerAddress,
        data: redeemCalldata,
        value: 0n,
      },
    ],
    ...(await getGasPrice()),
  });

  console.log("Redeem UserOp Hash:", redeemUserOpHash);

  const redeemReceipt = await bundlerWithPaymaster.waitForUserOperationReceipt({
    hash: redeemUserOpHash,
  });

  console.log("✅ Delegation redeemed");
  console.log("Redeem Tx:", redeemReceipt.receipt.transactionHash);

  /**
   * 8. Balance check.
   */
  const recipientAfter = await publicClient.getBalance({
    address: RECIPIENT,
  });

  const aliceAfterRedeem = await publicClient.getBalance({
    address: aliceSmartAccount.address,
  });

  console.log("\n=== Balance Delta ===");
  console.log(
    "Alice delta:",
    formatEther(aliceAfterRedeem - aliceBeforeRedeem),
    "ETH",
  );
  console.log(
    "Recipient delta:",
    formatEther(recipientAfter - recipientBefore),
    "ETH",
  );

  console.log("\n=== Final Balances ===");
  await logBalance("Alice final balance", aliceSmartAccount.address);
  await logBalance("Recipient final balance", RECIPIENT);
};

main().catch(console.error);
