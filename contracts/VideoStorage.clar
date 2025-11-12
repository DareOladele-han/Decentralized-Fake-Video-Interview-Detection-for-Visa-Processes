(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-SESSION-ID u101)
(define-constant ERR-INVALID-HASH u102)
(define-constant ERR-INVALID-TIMESTAMP u103)
(define-constant ERR-INVALID-GEOLOCATION u104)
(define-constant ERR-INVALID-METADATA u105)
(define-constant ERR-SESSION-ALREADY-EXISTS u106)
(define-constant ERR-SESSION-NOT-FOUND u107)
(define-constant ERR-INVALID-MERKLE-PROOF u108)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u109)
(define-constant ERR-INVALID-UPLOAD-FEE u110)
(define-constant ERR-MAX-SESSIONS-EXCEEDED u111)
(define-constant ERR-INVALID-UPDATE-PARAM u112)
(define-constant ERR-UPDATE-NOT-ALLOWED u113)
(define-constant ERR-INVALID-STATUS u114)
(define-constant ERR-INVALID-OWNER u115)
(define-constant ERR-INVALID-PROOF-ROOT u116)
(define-constant ERR-INVALID-PROOF-LEAF u117)
(define-constant ERR-INVALID-STORAGE-PROVIDER u118)
(define-constant ERR-INVALID-EXPIRY u119)
(define-constant ERR-SESSION-EXPIRED u120)
(define-data-var next-session-id uint u0)
(define-data-var max-sessions uint u10000)
(define-data-var upload-fee uint u500)
(define-data-var authority-contract (optional principal) none)
(define-map sessions
  uint
  {
    hash: (string-ascii 64),
    timestamp: uint,
    geolocation: (string-ascii 50),
    metadata: (string-utf8 256),
    owner: principal,
    status: bool,
    merkle-root: (buff 32),
    expiry: uint,
    storage-provider: (string-ascii 20)
  }
)
(define-map sessions-by-hash
  (string-ascii 64)
  uint)
(define-map session-updates
  uint
  {
    update-hash: (string-ascii 64),
    update-timestamp: uint,
    update-geolocation: (string-ascii 50),
    updater: principal
  }
)
(define-read-only (get-session (id uint))
  (map-get? sessions id)
)
(define-read-only (get-session-updates (id uint))
  (map-get? session-updates id)
)
(define-read-only (is-session-registered (hash (string-ascii 64)))
  (is-some (map-get? sessions-by-hash hash))
)
(define-private (validate-hash (hash (string-ascii 64)))
  (if (and (> (len hash) u0) (<= (len hash) u64))
      (ok true)
      (err ERR-INVALID-HASH))
)
(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)
(define-private (validate-geolocation (geo (string-ascii 50)))
  (if (<= (len geo) u50)
      (ok true)
      (err ERR-INVALID-GEOLOCATION))
)
(define-private (validate-metadata (meta (string-utf8 256)))
  (if (<= (len meta) u256)
      (ok true)
      (err ERR-INVALID-METADATA))
)
(define-private (validate-merkle-root (root (buff 32)))
  (if (is-eq (len root) u32)
      (ok true)
      (err ERR-INVALID-PROOF-ROOT))
)
(define-private (validate-expiry (exp uint))
  (if (> exp block-height)
      (ok true)
      (err ERR-INVALID-EXPIRY))
)
(define-private (validate-storage-provider (prov (string-ascii 20)))
  (if (or (is-eq prov "IPFS") (is-eq prov "Arweave") (is-eq prov "Filecoin"))
      (ok true)
      (err ERR-INVALID-STORAGE-PROVIDER))
)
(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-NOT-AUTHORIZED))
)
(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)
(define-public (set-max-sessions (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-sessions new-max)
    (ok true)
  )
)
(define-public (set-upload-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPLOAD-FEE))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set upload-fee new-fee)
    (ok true)
  )
)
(define-public (upload-hash
  (hash (string-ascii 64))
  (geolocation (string-ascii 50))
  (metadata (string-utf8 256))
  (merkle-root (buff 32))
  (expiry uint)
  (storage-provider (string-ascii 20))
)
  (let (
        (next-id (var-get next-session-id))
        (current-max (var-get max-sessions))
        (authority (var-get authority-contract))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-SESSIONS-EXCEEDED))
    (try! (validate-hash hash))
    (try! (validate-geolocation geolocation))
    (try! (validate-metadata metadata))
    (try! (validate-merkle-root merkle-root))
    (try! (validate-expiry expiry))
    (try! (validate-storage-provider storage-provider))
    (asserts! (is-none (map-get? sessions-by-hash hash)) (err ERR-SESSION-ALREADY-EXISTS))
    (let ((authority-recipient (unwrap! authority (err ERR-AUTHORITY-NOT-VERIFIED))))
      (try! (stx-transfer? (var-get upload-fee) tx-sender authority-recipient))
    )
    (map-set sessions next-id
      {
        hash: hash,
        timestamp: block-height,
        geolocation: geolocation,
        metadata: metadata,
        owner: tx-sender,
        status: true,
        merkle-root: merkle-root,
        expiry: expiry,
        storage-provider: storage-provider
      }
    )
    (map-set sessions-by-hash hash next-id)
    (var-set next-session-id (+ next-id u1))
    (print { event: "hash-uploaded", id: next-id })
    (ok next-id)
  )
)
(define-public (update-session
  (session-id uint)
  (update-hash (string-ascii 64))
  (update-geolocation (string-ascii 50))
)
  (let ((session (map-get? sessions session-id)))
    (match session
      s
        (begin
          (asserts! (is-eq (get owner s) tx-sender) (err ERR-NOT-AUTHORIZED))
          (asserts! (< block-height (get expiry s)) (err ERR-SESSION-EXPIRED))
          (try! (validate-hash update-hash))
          (try! (validate-geolocation update-geolocation))
          (let ((existing (map-get? sessions-by-hash update-hash)))
            (match existing
              existing-id
                (asserts! (is-eq existing-id session-id) (err ERR-SESSION-ALREADY-EXISTS))
              (begin true)
            )
          )
          (let ((old-hash (get hash s)))
            (if (is-eq old-hash update-hash)
                (ok true)
                (begin
                  (map-delete sessions-by-hash old-hash)
                  (map-set sessions-by-hash update-hash session-id)
                  (ok true)
                )
            )
          )
          (map-set sessions session-id
            {
              hash: update-hash,
              timestamp: block-height,
              geolocation: update-geolocation,
              metadata: (get metadata s),
              owner: (get owner s),
              status: (get status s),
              merkle-root: (get merkle-root s),
              expiry: (get expiry s),
              storage-provider: (get storage-provider s)
            }
          )
          (map-set session-updates session-id
            {
              update-hash: update-hash,
              update-timestamp: block-height,
              update-geolocation: update-geolocation,
              updater: tx-sender
            }
          )
          (print { event: "session-updated", id: session-id })
          (ok true)
        )
      (err ERR-SESSION-NOT-FOUND)
    )
  )
)
(define-public (validate-integrity (session-id uint) (provided-hash (string-ascii 64)))
  (let ((session (map-get? sessions session-id)))
    (match session
      s
        (begin
          (asserts! (< block-height (get expiry s)) (err ERR-SESSION-EXPIRED))
          (ok (is-eq (get hash s) provided-hash))
        )
      (err ERR-SESSION-NOT-FOUND)
    )
  )
)
(define-public (get-session-count)
  (ok (var-get next-session-id))
)
(define-public (check-session-existence (hash (string-ascii 64)))
  (ok (is-session-registered hash))
)
(define-public (verify-merkle-proof (session-id uint) (leaf (buff 32)) (proof (list 10 (buff 32))))
  (let ((session (map-get? sessions session-id)))
    (match session
      s
        (let ((root (get merkle-root s)))
          (fold merkle-verify-proof proof (ok (is-eq (hash160 leaf) root)))
        )
      (err ERR-SESSION-NOT-FOUND)
    )
  )
)
(define-private (merkle-verify-proof (sibling (buff 32)) (acc (response bool uint)))
  (match acc
    ok-val
      (if ok-val
          (ok (is-eq (hash160 (concat sibling (unwrap-panic acc))) (unwrap-panic acc)))
          (err ERR-INVALID-MERKLE-PROOF))
    err-val (err err-val)
  )
)