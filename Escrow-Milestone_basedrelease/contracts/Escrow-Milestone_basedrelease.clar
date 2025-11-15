;; Milestone-Based Escrow Contract
;; Allows secure fund management with milestone-based releases

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-already-exists (err u103))
(define-constant err-invalid-state (err u104))
(define-constant err-insufficient-funds (err u105))
(define-constant err-milestone-not-completed (err u106))
(define-constant err-already-approved (err u107))
(define-constant err-already-released (err u108))
(define-constant err-invalid-percentage (err u109))
(define-constant err-dispute-active (err u110))

;; Data Variables
(define-data-var escrow-nonce uint u0)

;; Escrow States
;; 0 = Created, 1 = Funded, 2 = Active, 3 = Completed, 4 = Disputed, 5 = Cancelled

;; Data Maps
(define-map escrows
  { escrow-id: uint }
  {
    payer: principal,
    payee: principal,
    arbiter: principal,
    total-amount: uint,
    released-amount: uint,
    description: (string-ascii 500),
    state: uint,
    created-at: uint
  }
)

(define-map milestones
  { escrow-id: uint, milestone-id: uint }
  {
    description: (string-ascii 500),
    amount: uint,
    percentage: uint,
    is-completed: bool,
    is-approved: bool,
    is-released: bool,
    completed-by: (optional principal),
    approved-by: (optional principal)
  }
)

(define-map escrow-milestone-count
  { escrow-id: uint }
  { count: uint }
)

(define-map escrow-funds
  { escrow-id: uint }
  { balance: uint }
)

(define-map disputes
  { escrow-id: uint }
  {
    raised-by: principal,
    reason: (string-ascii 500),
    is-resolved: bool,
    resolution: (optional (string-ascii 500))
  }
)

;; Private Functions
(define-private (calculate-amount (total uint) (percentage uint))
  (/ (* total percentage) u100)
)

;; Create Escrow
(define-public (create-escrow
    (payee principal)
    (arbiter principal)
    (total-amount uint)
    (description (string-ascii 500))
  )
  (let
    (
      (new-id (+ (var-get escrow-nonce) u1))
    )
    (asserts! (is-none (map-get? escrows { escrow-id: new-id })) err-already-exists)
    (asserts! (> total-amount u0) err-insufficient-funds)
    
    (map-set escrows
      { escrow-id: new-id }
      {
        payer: tx-sender,
        payee: payee,
        arbiter: arbiter,
        total-amount: total-amount,
        released-amount: u0,
        description: description,
        state: u0,
        created-at: (unwrap-panic (get-stacks-block-info? time u0))
      }
    )
    
    (map-set escrow-milestone-count
      { escrow-id: new-id }
      { count: u0 }
    )
    
    (map-set escrow-funds
      { escrow-id: new-id }
      { balance: u0 }
    )
    
    (var-set escrow-nonce new-id)
    (ok new-id)
  )
)

;; Add Milestone
(define-public (add-milestone
    (escrow-id uint)
    (description (string-ascii 500))
    (percentage uint)
  )
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
      (milestone-count-data (unwrap! (map-get? escrow-milestone-count { escrow-id: escrow-id }) err-not-found))
      (current-count (get count milestone-count-data))
      (new-milestone-id (+ current-count u1))
      (amount (calculate-amount (get total-amount escrow) percentage))
    )
    (asserts! (is-eq tx-sender (get payer escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u0) err-invalid-state)
    (asserts! (and (> percentage u0) (<= percentage u100)) err-invalid-percentage)
    
    (map-set milestones
      { escrow-id: escrow-id, milestone-id: new-milestone-id }
      {
        description: description,
        amount: amount,
        percentage: percentage,
        is-completed: false,
        is-approved: false,
        is-released: false,
        completed-by: none,
        approved-by: none
      }
    )
    
    (map-set escrow-milestone-count
      { escrow-id: escrow-id }
      { count: new-milestone-id }
    )
    
    (ok new-milestone-id)
  )
)

;; Fund Escrow
(define-public (fund-escrow (escrow-id uint))
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
      (funds (unwrap! (map-get? escrow-funds { escrow-id: escrow-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get payer escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u0) err-invalid-state)
    
    (try! (stx-transfer? (get total-amount escrow) tx-sender (as-contract tx-sender)))
    
    (map-set escrow-funds
      { escrow-id: escrow-id }
      { balance: (get total-amount escrow) }
    )
    
    (map-set escrows
      { escrow-id: escrow-id }
      (merge escrow { state: u1 })
    )
    
    (ok true)
  )
)

;; Activate Escrow
(define-public (activate-escrow (escrow-id uint))
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get payer escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u1) err-invalid-state)
    
    (map-set escrows
      { escrow-id: escrow-id }
      (merge escrow { state: u2 })
    )
    
    (ok true)
  )
)

;; Mark Milestone as Completed
(define-public (complete-milestone
    (escrow-id uint)
    (milestone-id uint)
  )
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
      (milestone (unwrap! (map-get? milestones { escrow-id: escrow-id, milestone-id: milestone-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get payee escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u2) err-invalid-state)
    (asserts! (not (get is-completed milestone)) err-already-approved)
    
    (map-set milestones
      { escrow-id: escrow-id, milestone-id: milestone-id }
      (merge milestone { 
        is-completed: true,
        completed-by: (some tx-sender)
      })
    )
    
    (ok true)
  )
)

;; Approve Milestone
(define-public (approve-milestone
    (escrow-id uint)
    (milestone-id uint)
  )
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
      (milestone (unwrap! (map-get? milestones { escrow-id: escrow-id, milestone-id: milestone-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get payer escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u2) err-invalid-state)
    (asserts! (get is-completed milestone) err-milestone-not-completed)
    (asserts! (not (get is-approved milestone)) err-already-approved)
    
    (map-set milestones
      { escrow-id: escrow-id, milestone-id: milestone-id }
      (merge milestone { 
        is-approved: true,
        approved-by: (some tx-sender)
      })
    )
    
    (ok true)
  )
)

;; Release Milestone Payment
(define-public (release-milestone-payment
    (escrow-id uint)
    (milestone-id uint)
  )
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
      (milestone (unwrap! (map-get? milestones { escrow-id: escrow-id, milestone-id: milestone-id }) err-not-found))
      (funds (unwrap! (map-get? escrow-funds { escrow-id: escrow-id }) err-not-found))
    )
    (asserts! 
      (or 
        (is-eq tx-sender (get payer escrow))
        (is-eq tx-sender (get arbiter escrow))
      ) 
      err-unauthorized
    )
    (asserts! (is-eq (get state escrow) u2) err-invalid-state)
    (asserts! (get is-approved milestone) err-milestone-not-completed)
    (asserts! (not (get is-released milestone)) err-already-released)
    (asserts! (>= (get balance funds) (get amount milestone)) err-insufficient-funds)
    
    (try! (as-contract (stx-transfer? (get amount milestone) tx-sender (get payee escrow))))
    
    (map-set milestones
      { escrow-id: escrow-id, milestone-id: milestone-id }
      (merge milestone { is-released: true })
    )
    
    (map-set escrow-funds
      { escrow-id: escrow-id }
      { balance: (- (get balance funds) (get amount milestone)) }
    )
    
    (map-set escrows
      { escrow-id: escrow-id }
      (merge escrow { 
        released-amount: (+ (get released-amount escrow) (get amount milestone))
      })
    )
    
    (ok true)
  )
)

;; Raise Dispute
(define-public (raise-dispute
    (escrow-id uint)
    (reason (string-ascii 500))
  )
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
    )
    (asserts! 
      (or 
        (is-eq tx-sender (get payer escrow))
        (is-eq tx-sender (get payee escrow))
      ) 
      err-unauthorized
    )
    (asserts! (is-eq (get state escrow) u2) err-invalid-state)
    
    (map-set disputes
      { escrow-id: escrow-id }
      {
        raised-by: tx-sender,
        reason: reason,
        is-resolved: false,
        resolution: none
      }
    )
    
    (map-set escrows
      { escrow-id: escrow-id }
      (merge escrow { state: u4 })
    )
    
    (ok true)
  )
)

;; Resolve Dispute
(define-public (resolve-dispute
    (escrow-id uint)
    (resolution (string-ascii 500))
    (refund-percentage uint)
  )
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
      (dispute (unwrap! (map-get? disputes { escrow-id: escrow-id }) err-not-found))
      (funds (unwrap! (map-get? escrow-funds { escrow-id: escrow-id }) err-not-found))
      (refund-amount (calculate-amount (get balance funds) refund-percentage))
      (payee-amount (- (get balance funds) refund-amount))
    )
    (asserts! (is-eq tx-sender (get arbiter escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u4) err-invalid-state)
    (asserts! (not (get is-resolved dispute)) err-already-approved)
    (asserts! (<= refund-percentage u100) err-invalid-percentage)
    
    ;; Transfer refund to payer
    (if (> refund-amount u0)
      (try! (as-contract (stx-transfer? refund-amount tx-sender (get payer escrow))))
      true
    )
    
    ;; Transfer remaining to payee
    (if (> payee-amount u0)
      (try! (as-contract (stx-transfer? payee-amount tx-sender (get payee escrow))))
      true
    )
    
    (map-set disputes
      { escrow-id: escrow-id }
      (merge dispute { 
        is-resolved: true,
        resolution: (some resolution)
      })
    )
    
    (map-set escrow-funds
      { escrow-id: escrow-id }
      { balance: u0 }
    )
    
    (map-set escrows
      { escrow-id: escrow-id }
      (merge escrow { state: u3 })
    )
    
    (ok true)
  )
)

;; Cancel Escrow (only before funding)
(define-public (cancel-escrow (escrow-id uint))
  (let
    (
      (escrow (unwrap! (map-get? escrows { escrow-id: escrow-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get payer escrow)) err-unauthorized)
    (asserts! (is-eq (get state escrow) u0) err-invalid-state)
    
    (map-set escrows
      { escrow-id: escrow-id }
      (merge escrow { state: u5 })
    )
    
    (ok true)
  )
)

;; Read-Only Functions
(define-read-only (get-escrow (escrow-id uint))
  (map-get? escrows { escrow-id: escrow-id })
)

(define-read-only (get-milestone (escrow-id uint) (milestone-id uint))
  (map-get? milestones { escrow-id: escrow-id, milestone-id: milestone-id })
)

(define-read-only (get-milestone-count (escrow-id uint))
  (default-to u0
    (get count
      (map-get? escrow-milestone-count { escrow-id: escrow-id })
    )
  )
)

(define-read-only (get-escrow-balance (escrow-id uint))
  (default-to u0
    (get balance
      (map-get? escrow-funds { escrow-id: escrow-id })
    )
  )
)

(define-read-only (get-dispute (escrow-id uint))
  (map-get? disputes { escrow-id: escrow-id })
)

(define-read-only (get-current-nonce)
  (var-get escrow-nonce)
)

(define-read-only (get-escrow-state (escrow-id uint))
  (match (map-get? escrows { escrow-id: escrow-id })
    escrow (ok (get state escrow))
    err-not-found
  )
)

(define-read-only (get-released-amount (escrow-id uint))
  (match (map-get? escrows { escrow-id: escrow-id })
    escrow (ok (get released-amount escrow))
    err-not-found
  )
)

(define-read-only (is-milestone-approved (escrow-id uint) (milestone-id uint))
  (match (map-get? milestones { escrow-id: escrow-id, milestone-id: milestone-id })
    milestone (ok (get is-approved milestone))
    err-not-found
  )
)