import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_SESSION_ID = 101;
const ERR_INVALID_SCORE = 102;
const ERR_REQUEST_ALREADY_FULFILLED = 103;
const ERR_REQUEST_NOT_FOUND = 104;
const ERR_INSUFFICIENT_STAKE = 105;
const ERR_INVALID_ORACLE = 106;
const ERR_INVALID_STAKE_AMOUNT = 107;
const ERR_ALREADY_REQUESTED = 108;
const ERR_INVALID_THRESHOLD = 109;
const ERR_MAX_REQUESTS_EXCEEDED = 120;

interface Request {
  sessionId: number;
  videoHash: string;
  requester: string;
  timestamp: number;
  fulfilled: boolean;
  score: number | null;
  verifier: string | null;
  stake: number;
}

interface Verifier {
  totalStaked: number;
  verifiedCount: number;
  slashedCount: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class VerificationEngineMock {
  state: {
    nextRequestId: number;
    maxRequests: number;
    minStake: number;
    rewardRate: number;
    expiryBlocks: number;
    oraclePrincipal: string;
    authThreshold: number;
    tokenContract: string;
    requests: Map<number, Request>;
    verifiers: Map<string, Verifier>;
  } = {
    nextRequestId: 0,
    maxRequests: 10000,
    minStake: 100,
    rewardRate: 5,
    expiryBlocks: 144,
    oraclePrincipal: "ST1TEST",
    authThreshold: 80,
    tokenContract: "ST1TOKEN",
    requests: new Map(),
    verifiers: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  tokenBalances: Map<string, number> = new Map([["ST2VERIFIER", 200]]);
  tokenTransfers: Array<{ amount: number; from: string; to: string }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextRequestId: 0,
      maxRequests: 10000,
      minStake: 100,
      rewardRate: 5,
      expiryBlocks: 144,
      oraclePrincipal: "ST1TEST",
      authThreshold: 80,
      tokenContract: "ST1TOKEN",
      requests: new Map(),
      verifiers: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.tokenBalances = new Map([["ST2VERIFIER", 200]]);
    this.tokenTransfers = [];
  }

  isOracle(p: string): boolean {
    return p === this.state.oraclePrincipal;
  }

  setOraclePrincipal(newOracle: string): Result<boolean> {
    if (newOracle === this.caller) return { ok: false, value: false };
    if (this.caller !== "ST1TEST") return { ok: false, value: false };
    this.state.oraclePrincipal = newOracle;
    return { ok: true, value: true };
  }

  setAuthThreshold(newThresh: number): Result<boolean> {
    if (newThresh <= 0 || newThresh > 100) return { ok: false, value: false };
    if (this.caller !== "ST1TEST") return { ok: false, value: false };
    this.state.authThreshold = newThresh;
    return { ok: true, value: true };
  }

  setMinStake(newMin: number): Result<boolean> {
    if (newMin <= 0) return { ok: false, value: false };
    if (this.caller !== "ST1TEST") return { ok: false, value: false };
    this.state.minStake = newMin;
    return { ok: true, value: true };
  }

  setRewardRate(newRate: number): Result<boolean> {
    if (newRate <= 0 || newRate > 20) return { ok: false, value: false };
    if (this.caller !== "ST1TEST") return { ok: false, value: false };
    this.state.rewardRate = newRate;
    return { ok: true, value: true };
  }

  setExpiryBlocks(newExp: number): Result<boolean> {
    if (newExp <= 0) return { ok: false, value: false };
    if (this.caller !== "ST1TEST") return { ok: false, value: false };
    this.state.expiryBlocks = newExp;
    return { ok: true, value: true };
  }

  setTokenContract(newToken: string): Result<boolean> {
    if (newToken === this.caller) return { ok: false, value: false };
    if (this.caller !== "ST1TEST") return { ok: false, value: false };
    this.state.tokenContract = newToken;
    return { ok: true, value: true };
  }

  requestVerification(sessionId: number, videoHash: string): Result<number> {
    if (this.state.nextRequestId >= this.state.maxRequests) return { ok: false, value: ERR_MAX_REQUESTS_EXCEEDED };
    if (sessionId <= 0) return { ok: false, value: ERR_INVALID_SESSION_ID };
    if (this.state.requests.has(this.state.nextRequestId)) return { ok: false, value: ERR_ALREADY_REQUESTED };
    const id = this.state.nextRequestId;
    this.state.requests.set(id, {
      sessionId,
      videoHash,
      requester: this.caller,
      timestamp: this.blockHeight,
      fulfilled: false,
      score: null,
      verifier: null,
      stake: 0,
    });
    this.state.nextRequestId++;
    return { ok: true, value: id };
  }

  fulfillOracle(requestId: number, score: number, verifier: string): Result<boolean> {
    const req = this.state.requests.get(requestId);
    if (!req) return { ok: false, value: false };
    const stakeRequired = this.state.minStake;
    const bal = this.tokenBalances.get(verifier) || 0;
    if (!this.isOracle(this.caller)) return { ok: false, value: false };
    if (req.fulfilled) return { ok: false, value: false };
    if (this.blockHeight >= req.timestamp + this.state.expiryBlocks) return { ok: false, value: false };
    if (score < 0 || score > 100) return { ok: false, value: false };
    if (stakeRequired < this.state.minStake) return { ok: false, value: false };
    if (bal < stakeRequired) return { ok: false, value: false };
    this.tokenTransfers.push({ amount: stakeRequired, from: verifier, to: "CONTRACT" });
    this.tokenBalances.set(verifier, bal - stakeRequired);
    this.state.requests.set(requestId, {
      ...req,
      fulfilled: true,
      score,
      verifier,
      stake: stakeRequired,
    });
    let v = this.state.verifiers.get(verifier) || { totalStaked: 0, verifiedCount: 0, slashedCount: 0 };
    v = { ...v, totalStaked: v.totalStaked + stakeRequired, verifiedCount: v.verifiedCount + 1 };
    this.state.verifiers.set(verifier, v);
    if (score >= this.state.authThreshold) {
      const reward = Math.floor((stakeRequired * this.state.rewardRate) / 100);
      this.tokenTransfers.push({ amount: stakeRequired + reward, from: "CONTRACT", to: verifier });
      this.tokenBalances.set(verifier, (this.tokenBalances.get(verifier) || 0) + stakeRequired + reward);
    } else {
      const slashAmount = Math.floor(stakeRequired / 2);
      this.tokenTransfers.push({ amount: slashAmount, from: "CONTRACT", to: this.state.oraclePrincipal });
      this.tokenBalances.set(this.state.oraclePrincipal, (this.tokenBalances.get(this.state.oraclePrincipal) || 0) + slashAmount);
      v = { ...v, totalStaked: v.totalStaked - slashAmount, slashedCount: v.slashedCount + 1 };
      this.state.verifiers.set(verifier, v);
    }
    return { ok: true, value: true };
  }

  getRequestCount(): Result<number> {
    return { ok: true, value: this.state.nextRequestId };
  }

  isAuthentic(requestId: number): Result<boolean> {
    const req = this.state.requests.get(requestId);
    if (!req) return { ok: false, value: false };
    if (req.score === null) return { ok: false, value: false };
    return { ok: true, value: req.score >= this.state.authThreshold };
  }
}

describe("VerificationEngine", () => {
  let contract: VerificationEngineMock;

  beforeEach(() => {
    contract = new VerificationEngineMock();
    contract.reset();
  });

  it("requests verification successfully", () => {
    const result = contract.requestVerification(1, "hash123");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const req = contract.state.requests.get(0);
    expect(req?.sessionId).toBe(1);
    expect(req?.videoHash).toBe("hash123");
    expect(req?.requester).toBe("ST1TEST");
    expect(req?.fulfilled).toBe(false);
    expect(req?.score).toBe(null);
    expect(req?.verifier).toBe(null);
    expect(req?.stake).toBe(0);
  });

  it("rejects invalid session id", () => {
    const result = contract.requestVerification(0, "hash123");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_SESSION_ID);
  });

  it("rejects fulfill by non-oracle", () => {
    contract.requestVerification(1, "hash123");
    contract.caller = "ST3FAKE";
    const result = contract.fulfillOracle(0, 85, "ST2VERIFIER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects fulfill for non-existent request", () => {
    contract.caller = contract.state.oraclePrincipal;
    const result = contract.fulfillOracle(99, 85, "ST2VERIFIER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects fulfill if already fulfilled", () => {
    contract.requestVerification(1, "hash123");
    contract.caller = contract.state.oraclePrincipal;
    contract.fulfillOracle(0, 85, "ST2VERIFIER");
    const result = contract.fulfillOracle(0, 90, "ST2VERIFIER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects fulfill if expired", () => {
    contract.requestVerification(1, "hash123");
    contract.blockHeight += 145;
    contract.caller = contract.state.oraclePrincipal;
    const result = contract.fulfillOracle(0, 85, "ST2VERIFIER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects invalid score", () => {
    contract.requestVerification(1, "hash123");
    contract.caller = contract.state.oraclePrincipal;
    const result = contract.fulfillOracle(0, 101, "ST2VERIFIER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects insufficient stake", () => {
    contract.requestVerification(1, "hash123");
    contract.caller = contract.state.oraclePrincipal;
    contract.tokenBalances.set("ST2VERIFIER", 50);
    const result = contract.fulfillOracle(0, 85, "ST2VERIFIER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets oracle principal successfully", () => {
    const result = contract.setOraclePrincipal("ST3NEW");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.oraclePrincipal).toBe("ST3NEW");
  });

  it("rejects invalid oracle principal", () => {
    const result = contract.setOraclePrincipal("ST1TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets auth threshold successfully", () => {
    const result = contract.setAuthThreshold(75);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authThreshold).toBe(75);
  });

  it("rejects invalid auth threshold", () => {
    const result = contract.setAuthThreshold(101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets min stake successfully", () => {
    const result = contract.setMinStake(200);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.minStake).toBe(200);
  });

  it("rejects invalid min stake", () => {
    const result = contract.setMinStake(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets reward rate successfully", () => {
    const result = contract.setRewardRate(10);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.rewardRate).toBe(10);
  });

  it("rejects invalid reward rate", () => {
    const result = contract.setRewardRate(21);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets expiry blocks successfully", () => {
    const result = contract.setExpiryBlocks(200);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.expiryBlocks).toBe(200);
  });

  it("rejects invalid expiry blocks", () => {
    const result = contract.setExpiryBlocks(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets token contract successfully", () => {
    const result = contract.setTokenContract("ST4NEWTOKEN");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.tokenContract).toBe("ST4NEWTOKEN");
  });

  it("rejects invalid token contract", () => {
    const result = contract.setTokenContract("ST1TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("gets request count correctly", () => {
    contract.requestVerification(1, "hash1");
    contract.requestVerification(2, "hash2");
    const result = contract.getRequestCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks is authentic correctly", () => {
    contract.requestVerification(1, "hash123");
    contract.caller = contract.state.oraclePrincipal;
    contract.fulfillOracle(0, 85, "ST2VERIFIER");
    const result = contract.isAuthentic(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
  });

  it("checks is not authentic correctly", () => {
    contract.requestVerification(1, "hash123");
    contract.caller = contract.state.oraclePrincipal;
    contract.fulfillOracle(0, 70, "ST2VERIFIER");
    const result = contract.isAuthentic(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(false);
  });

  it("rejects is authentic for unfulfilled", () => {
    contract.requestVerification(1, "hash123");
    const result = contract.isAuthentic(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects is authentic for non-existent", () => {
    const result = contract.isAuthentic(99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("parses video hash with Clarity", () => {
    const cv = stringAsciiCV("hash123");
    expect(cv.value).toBe("hash123");
  });

  it("parses score with Clarity", () => {
    const cv = uintCV(85);
    expect(cv.value).toEqual(BigInt(85));
  });

  it("rejects max requests exceeded", () => {
    contract.state.maxRequests = 1;
    contract.requestVerification(1, "hash1");
    const result = contract.requestVerification(2, "hash2");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_REQUESTS_EXCEEDED);
  });
});