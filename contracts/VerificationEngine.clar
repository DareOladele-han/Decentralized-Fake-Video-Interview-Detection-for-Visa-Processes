(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-SESSION-ID u101)
(define-constant ERR-INVALID-SCORE u102)
(define-constant ERR-REQUEST-ALREADY-FULFILLED u103)
(define-constant ERR-REQUEST-NOT-FOUND u104)
(define-constant ERR-INSUFFICIENT-STAKE u105)
(define-constant ERR-INVALID-ORACLE u106)
(define-constant ERR-INVALID-STAKE-AMOUNT u107)
(define-constant ERR-ALREADY-REQUESTED u108)
(define-constant ERR-INVALID-THRESHOLD u109)
(define-constant ERR-ORACLE-NOT-VERIFIED u110)
(define-constant ERR-INVALID-REQUESTER u111)
(define-constant ERR-INVALID-VERIFIER u112)
(define-constant ERR-SLASH-FAILED u113)
(define-constant ERR-REWARD-FAILED u114)
(define-constant ERR-INVALID-TIMESTAMP u115)
(define-constant ERR-REQUEST-EXPIRED u116)
(define-constant ERR-INVALID-MIN-STAKE u117)
(define-constant ERR-INVALID-REWARD-RATE u118)
(define-constant ERR-INVALID-EXPIRY u119)
(define-constant ERR-MAX-REQUESTS-EXCEEDED u120)

(define-data-var next-request-id uint u0)
(define-data-var max-requests uint u10000)
(define-data-var min-stake uint u100)
(define-data-var reward-rate uint u5)
(define-data-var expiry-blocks uint u144)
(define-data-var oracle-principal principal tx-sender)
(define-data-var auth-threshold uint u80)
(define-data-var token-contract principal tx-sender)

(define-map requests
  uint
  {
    session-id: uint,
    video-hash: (string-ascii 64),
    requester: principal,
    timestamp: uint,
    fulfilled: bool,
    score: (optional uint),
    verifier: (optional principal),
    stake: uint
  }
)

(define-map verifiers
  principal
  {
    total-staked: uint,
    verified-count: uint,
    slashed-count: uint
  }
)

(define-trait vguard-token-trait
  (
    (transfer (uint principal principal) (response bool uint))
    (get-balance (principal) (response uint uint))
  )
)

(define-read-only (get-request (id uint))
  (map-get? requests id)
)

(define-read-only (get-verifier (p principal))
  (map-get? verifiers p)
)

(define-read-only (is-oracle (p principal))
  (is-eq p (var-get oracle-principal))
)

(define-private (validate-session-id (sid uint))
  (if (> sid u0)
    (ok true)
    (err ERR-INVALID-SESSION-ID))
)

(define-private (validate-score (score uint))
  (if (and (>= score u0) (<= score u100))
    (ok true)
    (err ERR-INVALID-SCORE))
)

(define-private (validate-stake (amount uint))
  (if (>= amount (var-get min-stake))
    (ok true)
    (err ERR-INVALID-STAKE-AMOUNT))
)

(define-private (validate-threshold (thresh uint))
  (if (and (> thresh u0) (<= thresh u100))
    (ok true)
    (err ERR-INVALID-THRESHOLD))
)

(define-private (validate-expiry (exp uint))
  (if (> exp u0)
    (ok true)
    (err ERR-INVALID-EXPIRY))
)

(define-private (validate-min-stake (min uint))
  (if (> min u0)
    (ok true)
    (err ERR-INVALID-MIN-STAKE))
)

(define-private (validate-reward-rate (rate uint))
  (if (and (> rate u0) (<= rate u20))
    (ok true)
    (err ERR-INVALID-REWARD-RATE))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p tx-sender))
    (ok true)
    (err ERR-NOT-AUTHORIZED))
)

(define-public (set-oracle-principal (new-oracle principal))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-oracle tx-sender)) (err ERR-NOT-AUTHORIZED))
    (var-set oracle-principal new-oracle)
    (ok true)
  )
)

(define-public (set-auth-threshold (new-thresh uint))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR-NOT-AUTHORIZED))
    (asserts! (and (> new-thresh u0) (<= new-thresh u100)) (err ERR-INVALID-THRESHOLD))
    (var-set auth-threshold new-thresh)
    (ok true)
  )
)

(define-public (set-min-stake (new-min uint))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-min u0) (err ERR-INVALID-MIN-STAKE))
    (var-set min-stake new-min)
    (ok true)
  )
)

(define-public (set-reward-rate (new-rate uint))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR-NOT-AUTHORIZED))
    (asserts! (and (> new-rate u0) (<= new-rate u20)) (err ERR-INVALID-REWARD-RATE))
    (var-set reward-rate new-rate)
    (ok true)
  )
)

(define-public (set-expiry-blocks (new-exp uint))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-exp u0) (err ERR-INVALID-EXPIRY))
    (var-set expiry-blocks new-exp)
    (ok true)
  )
)

(define-public (set-token-contract (new-token principal))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-token tx-sender)) (err ERR-NOT-AUTHORIZED))
    (var-set token-contract new-token)
    (ok true)
  )
)

(define-public (request-verification (session-id uint) (video-hash (string-ascii 64)))
  (let (
    (next-id (var-get next-request-id))
    (current-max (var-get max-requests))
  )
    (asserts! (< next-id current-max) (err ERR-MAX-REQUESTS-EXCEEDED))
    (asserts! (> session-id u0) (err ERR-INVALID-SESSION-ID))
    (asserts! (is-none (map-get? requests next-id)) (err ERR-ALREADY-REQUESTED))
    (map-set requests next-id
      {
        session-id: session-id,
        video-hash: video-hash,
        requester: tx-sender,
        timestamp: block-height,
        fulfilled: false,
        score: none,
        verifier: none,
        stake: u0
      }
    )
    (var-set next-request-id (+ next-id u1))
    (print { event: "verification-requested", id: next-id, session: session-id })
    (ok next-id)
  )
)

(define-public (fulfill-oracle (request-id uint) (score uint) (verifier principal))
  (let (
    (req (unwrap! (map-get? requests request-id) (err ERR-REQUEST-NOT-FOUND)))
    (stake-required (var-get min-stake))
    (token (unwrap! (contract-call? (var-get token-contract) get-balance verifier) (err ERR-REWARD-FAILED)))
  )
    (asserts! (is-oracle tx-sender) (err ERR-INVALID-ORACLE))
    (asserts! (not (get fulfilled req)) (err ERR-REQUEST-ALREADY-FULFILLED))
    (asserts! (>= (+ (get timestamp req) (var-get expiry-blocks)) block-height) (err ERR-REQUEST-EXPIRED))
    (asserts! (and (>= score u0) (<= score u100)) (err ERR-INVALID-SCORE))
    (asserts! (>= token stake-required) (err ERR-INSUFFICIENT-STAKE))
    (try! (contract-call? (var-get token-contract) transfer stake-required verifier (as-contract tx-sender)))
    (map-set requests request-id
      (merge req
        {
          fulfilled: true,
          score: (some score),
          verifier: (some verifier),
          stake: stake-required
        }
      )
    )
    (let (
      (v (default-to { total-staked: u0, verified-count: u0, slashed-count: u0 } (map-get? verifiers verifier)))
    )
      (map-set verifiers verifier
        {
          total-staked: (+ (get total-staked v) stake-required),
          verified-count: (+ (get verified-count v) u1),
          slashed-count: (get slashed-count v)
        }
      )
    )
    (if (>= score (var-get auth-threshold))
      (try! (reward-verifier verifier stake-required))
      (try! (slash-verifier verifier stake-required))
    )
    (print { event: "verification-fulfilled", id: request-id, score: score })
    (ok true)
  )
)

(define-private (reward-verifier (verifier principal) (stake uint))
  (let (
    (reward (/ (* stake (var-get reward-rate)) u100))
  )
    (try! (as-contract (contract-call? (var-get token-contract) transfer (+ stake reward) (as-contract tx-sender) verifier)))
    (ok true)
  )
)

(define-private (slash-verifier (verifier principal) (stake uint))
  (let (
    (slash-amount (/ stake u2))
    (v (unwrap! (map-get? verifiers verifier) (err ERR-INVALID-VERIFIER)))
  )
    (try! (as-contract (contract-call? (var-get token-contract) transfer slash-amount (as-contract tx-sender) (var-get oracle-principal))))
    (map-set verifiers verifier
      {
        total-staked: (- (get total-staked v) slash-amount),
        verified-count: (get verified-count v),
        slashed-count: (+ (get slashed-count v) u1)
      }
    )
    (ok true)
  )
)

(define-public (get-request-count)
  (ok (var-get next-request-id))
)

(define-public (is-authentic (request-id uint))
  (let (
    (req (unwrap! (map-get? requests request-id) (err ERR-REQUEST-NOT-FOUND)))
    (score-opt (get score req))
  )
    (match score-opt
      score (ok (>= score (var-get auth-threshold)))
      (err ERR-REQUEST-NOT-FULFILLED)
    )
  )
)