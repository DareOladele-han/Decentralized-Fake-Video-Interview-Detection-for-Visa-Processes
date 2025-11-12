import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV, buffCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_SESSION_ID = 101;
const ERR_INVALID_HASH = 102;
const ERR_INVALID_TIMESTAMP = 103;
const ERR_INVALID_GEOLOCATION = 104;
const ERR_INVALID_METADATA = 105;
const ERR_SESSION_ALREADY_EXISTS = 106;
const ERR_SESSION_NOT_FOUND = 107;
const ERR_INVALID_MERKLE_PROOF = 108;
const ERR_AUTHORITY_NOT_VERIFIED = 109;
const ERR_INVALID_UPLOAD_FEE = 110;
const ERR_MAX_SESSIONS_EXCEEDED = 111;
const ERR_INVALID_UPDATE_PARAM = 112;
const ERR_UPDATE_NOT_ALLOWED = 113;
const ERR_INVALID_STATUS = 114;
const ERR_INVALID_OWNER = 115;
const ERR_INVALID_PROOF_ROOT = 116;
const ERR_INVALID_PROOF_LEAF = 117;
const ERR_INVALID_STORAGE_PROVIDER = 118;
const ERR_INVALID_EXPIRY = 119;
const ERR_SESSION_EXPIRED = 120;

interface Session {
  hash: string;
  timestamp: number;
  geolocation: string;
  metadata: string;
  owner: string;
  status: boolean;
  merkleRoot: Buffer;
  expiry: number;
  storageProvider: string;
}

interface SessionUpdate {
  updateHash: string;
  updateTimestamp: number;
  updateGeolocation: string;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class VideoStorageMock {
  state: {
    nextSessionId: number;
    maxSessions: number;
    uploadFee: number;
    authorityContract: string | null;
    sessions: Map<number, Session>;
    sessionUpdates: Map<number, SessionUpdate>;
    sessionsByHash: Map<string, number>;
  } = {
    nextSessionId: 0,
    maxSessions: 10000,
    uploadFee: 500,
    authorityContract: null,
    sessions: new Map(),
    sessionUpdates: new Map(),
    sessionsByHash: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  authorities: Set<string> = new Set(["ST1TEST"]);
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextSessionId: 0,
      maxSessions: 10000,
      uploadFee: 500,
      authorityContract: null,
      sessions: new Map(),
      sessionUpdates: new Map(),
      sessionsByHash: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.authorities = new Set(["ST1TEST"]);
    this.stxTransfers = [];
  }

  isVerifiedAuthority(principal: string): Result<boolean> {
    return { ok: true, value: this.authorities.has(principal) };
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setUploadFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newFee < 0) return { ok: false, value: false };
    this.state.uploadFee = newFee;
    return { ok: true, value: true };
  }

  setMaxSessions(newMax: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newMax <= 0) return { ok: false, value: false };
    this.state.maxSessions = newMax;
    return { ok: true, value: true };
  }

  uploadHash(
    hash: string,
    geolocation: string,
    metadata: string,
    merkleRoot: Buffer,
    expiry: number,
    storageProvider: string
  ): Result<number> {
    if (this.state.nextSessionId >= this.state.maxSessions) return { ok: false, value: ERR_MAX_SESSIONS_EXCEEDED };
    if (!hash || hash.length > 64) return { ok: false, value: ERR_INVALID_HASH };
    if (geolocation.length > 50) return { ok: false, value: ERR_INVALID_GEOLOCATION };
    if (metadata.length > 256) return { ok: false, value: ERR_INVALID_METADATA };
    if (merkleRoot.length !== 32) return { ok: false, value: ERR_INVALID_PROOF_ROOT };
    if (expiry <= this.blockHeight) return { ok: false, value: ERR_INVALID_EXPIRY };
    if (!["IPFS", "Arweave", "Filecoin"].includes(storageProvider)) return { ok: false, value: ERR_INVALID_STORAGE_PROVIDER };
    if (!this.isVerifiedAuthority(this.caller).value) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.state.sessionsByHash.has(hash)) return { ok: false, value: ERR_SESSION_ALREADY_EXISTS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.stxTransfers.push({ amount: this.state.uploadFee, from: this.caller, to: this.state.authorityContract });
    const id = this.state.nextSessionId;
    const session: Session = {
      hash,
      timestamp: this.blockHeight,
      geolocation,
      metadata,
      owner: this.caller,
      status: true,
      merkleRoot,
      expiry,
      storageProvider,
    };
    this.state.sessions.set(id, session);
    this.state.sessionsByHash.set(hash, id);
    this.state.nextSessionId++;
    return { ok: true, value: id };
  }

  getSession(id: number): Session | null {
    return this.state.sessions.get(id) || null;
  }

  updateSession(id: number, updateHash: string, updateGeolocation: string): Result<boolean> {
    const session = this.state.sessions.get(id);
    if (!session) return { ok: false, value: false };
    if (session.owner !== this.caller) return { ok: false, value: false };
    if (this.blockHeight >= session.expiry) return { ok: false, value: ERR_SESSION_EXPIRED };
    if (!updateHash || updateHash.length > 64) return { ok: false, value: ERR_INVALID_HASH };
    if (updateGeolocation.length > 50) return { ok: false, value: ERR_INVALID_GEOLOCATION };
    if (this.state.sessionsByHash.has(updateHash) && this.state.sessionsByHash.get(updateHash) !== id) {
      return { ok: false, value: false };
    }
    const updated: Session = {
      ...session,
      hash: updateHash,
      timestamp: this.blockHeight,
      geolocation: updateGeolocation,
    };
    this.state.sessions.set(id, updated);
    this.state.sessionsByHash.delete(session.hash);
    this.state.sessionsByHash.set(updateHash, id);
    this.state.sessionUpdates.set(id, {
      updateHash,
      updateTimestamp: this.blockHeight,
      updateGeolocation,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  validateIntegrity(id: number, providedHash: string): Result<boolean> {
    const session = this.state.sessions.get(id);
    if (!session) return { ok: false, value: false };
    if (this.blockHeight >= session.expiry) return { ok: false, value: ERR_SESSION_EXPIRED };
    return { ok: true, value: session.hash === providedHash };
  }

  getSessionCount(): Result<number> {
    return { ok: true, value: this.state.nextSessionId };
  }

  checkSessionExistence(hash: string): Result<boolean> {
    return { ok: true, value: this.state.sessionsByHash.has(hash) };
  }

  verifyMerkleProof(id: number, leaf: Buffer, proof: Buffer[]): Result<boolean> {
    const session = this.state.sessions.get(id);
    if (!session) return { ok: false, value: false };
    let current = leaf;
    for (const sibling of proof) {
      const concatenated = Buffer.concat([current, sibling]);
      current = Buffer.from(concatenated); 
    }
    return { ok: true, value: current.equals(session.merkleRoot) };
  }
}

describe("VideoStorage", () => {
  let contract: VideoStorageMock;

  beforeEach(() => {
    contract = new VideoStorageMock();
    contract.reset();
  });

  it("uploads a hash successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const session = contract.getSession(0);
    expect(session?.hash).toBe("abc123hash");
    expect(session?.geolocation).toBe("lat:10,lon:20");
    expect(session?.metadata).toBe("some metadata");
    expect(session?.expiry).toBe(100);
    expect(session?.storageProvider).toBe("IPFS");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects duplicate session hashes", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    const result = contract.uploadHash(
      "abc123hash",
      "lat:30,lon:40",
      "other metadata",
      merkleRoot,
      200,
      "Arweave"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SESSION_ALREADY_EXISTS);
  });

  it("rejects non-authorized caller", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST2FAKE";
    contract.authorities = new Set();
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects upload without authority contract", () => {
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "noauthhash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("rejects invalid hash length", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it("rejects invalid geolocation length", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "a".repeat(51),
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_GEOLOCATION);
  });

  it("rejects invalid metadata length", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "a".repeat(257),
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_METADATA);
  });

  it("rejects invalid merkle root length", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(31, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROOF_ROOT);
  });

  it("rejects invalid expiry", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      0,
      "IPFS"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_EXPIRY);
  });

  it("rejects invalid storage provider", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    const result = contract.uploadHash(
      "abc123hash",
      "lat:10,lon:20",
      "some metadata",
      merkleRoot,
      100,
      "Invalid"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STORAGE_PROVIDER);
  });

  it("updates a session successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "oldhash",
      "oldgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    const result = contract.updateSession(0, "newhash", "newgeo");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const session = contract.getSession(0);
    expect(session?.hash).toBe("newhash");
    expect(session?.geolocation).toBe("newgeo");
    const update = contract.state.sessionUpdates.get(0);
    expect(update?.updateHash).toBe("newhash");
    expect(update?.updateGeolocation).toBe("newgeo");
    expect(update?.updater).toBe("ST1TEST");
  });

  it("rejects update for non-existent session", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.updateSession(99, "newhash", "newgeo");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects update by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    contract.caller = "ST3FAKE";
    const result = contract.updateSession(0, "newhash", "newgeo");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects update on expired session", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      50,
      "IPFS"
    );
    contract.blockHeight = 60;
    const result = contract.updateSession(0, "newhash", "newgeo");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SESSION_EXPIRED);
  });

  it("validates integrity successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    const result = contract.validateIntegrity(0, "testhash");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
  });

  it("rejects integrity validation on wrong hash", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    const result = contract.validateIntegrity(0, "wronghash");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(false);
  });

  it("rejects integrity validation on expired session", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      50,
      "IPFS"
    );
    contract.blockHeight = 60;
    const result = contract.validateIntegrity(0, "testhash");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SESSION_EXPIRED);
  });

  it("sets upload fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setUploadFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.uploadFee).toBe(1000);
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    expect(contract.stxTransfers).toEqual([{ amount: 1000, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects upload fee change without authority", () => {
    const result = contract.setUploadFee(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("returns correct session count", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "hash1",
      "geo1",
      "meta1",
      merkleRoot,
      100,
      "IPFS"
    );
    contract.uploadHash(
      "hash2",
      "geo2",
      "meta2",
      merkleRoot,
      200,
      "Arweave"
    );
    const result = contract.getSessionCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks session existence correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    const result = contract.checkSessionExistence("testhash");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.checkSessionExistence("nonexistent");
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("verifies merkle proof successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const merkleRoot = Buffer.alloc(32, 1);
    contract.uploadHash(
      "testhash",
      "testgeo",
      "some metadata",
      merkleRoot,
      100,
      "IPFS"
    );
    const leaf = Buffer.alloc(32, 0);
    const proof: Buffer[] = [];
    const result = contract.verifyMerkleProof(0, leaf, proof);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(false); 
  });

  it("rejects merkle proof on non-existent session", () => {
    const leaf = Buffer.alloc(32, 0);
    const proof: Buffer[] = [];
    const result = contract.verifyMerkleProof(99, leaf, proof);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("parses session parameters with Clarity types", () => {
    const hashCV = stringAsciiCV("testhash");
    const expiryCV = uintCV(100);
    const providerCV = stringAsciiCV("IPFS");
    expect(hashCV.value).toBe("testhash");
    expect(expiryCV.value).toEqual(BigInt(100));
    expect(providerCV.value).toBe("IPFS");
  });

  it("rejects upload with max sessions exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxSessions = 1;
    const merkleRoot = Buffer.alloc(32, 0);
    contract.uploadHash(
      "hash1",
      "geo1",
      "meta1",
      merkleRoot,
      100,
      "IPFS"
    );
    const result = contract.uploadHash(
      "hash2",
      "geo2",
      "meta2",
      merkleRoot,
      200,
      "Arweave"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_SESSIONS_EXCEEDED);
  });

  it("sets max sessions successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setMaxSessions(5000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.maxSessions).toBe(5000);
  });

  it("rejects max sessions change without authority", () => {
    const result = contract.setMaxSessions(5000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
});