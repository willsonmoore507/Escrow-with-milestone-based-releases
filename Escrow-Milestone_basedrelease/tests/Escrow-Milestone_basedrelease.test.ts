import { describe, it, expect, beforeEach } from 'vitest';

// Mock accounts
const accounts = {
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  payer: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5',
  payee: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG',
  arbiter: 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC',
};

// Simulated contract state
let contractState = {
  escrowNonce: 0,
  escrows: new Map(),
  milestones: new Map(),
  escrowMilestoneCount: new Map(),
  escrowFunds: new Map(),
  disputes: new Map(),
  stxBalances: new Map(),
};

// Initialize balances
contractState.stxBalances.set(accounts.payer, 1000000);
contractState.stxBalances.set(accounts.payee, 0);
contractState.stxBalances.set('contract', 0);

// Mock contract functions
const contract = {
  callPublic(method, args, sender) {
    switch (method) {
      case 'create-escrow':
        contractState.escrowNonce++;
        const escrowId = contractState.escrowNonce;
        contractState.escrows.set(escrowId, {
          payer: sender,
          payee: args[0],
          arbiter: args[1],
          totalAmount: args[2],
          releasedAmount: 0,
          description: args[3],
          state: 0, // Created
          createdAt: Date.now(),
        });
        contractState.escrowMilestoneCount.set(escrowId, 0);
        contractState.escrowFunds.set(escrowId, 0);
        return { type: 'ok', value: escrowId };

      case 'add-milestone':
        const addEscrowId = args[0];
        const escrow = contractState.escrows.get(addEscrowId);
        if (!escrow) return { type: 'error', value: 101 };
        if (sender !== escrow.payer) return { type: 'error', value: 102 };
        if (escrow.state !== 0) return { type: 'error', value: 104 };
        
        const percentage = args[2];
        if (percentage <= 0 || percentage > 100) return { type: 'error', value: 109 };
        
        const milestoneCount = contractState.escrowMilestoneCount.get(addEscrowId) + 1;
        const amount = Math.floor((escrow.totalAmount * percentage) / 100);
        const milestoneKey = `${addEscrowId}-${milestoneCount}`;
        
        contractState.milestones.set(milestoneKey, {
          description: args[1],
          amount: amount,
          percentage: percentage,
          isCompleted: false,
          isApproved: false,
          isReleased: false,
          completedBy: null,
          approvedBy: null,
        });
        
        contractState.escrowMilestoneCount.set(addEscrowId, milestoneCount);
        return { type: 'ok', value: milestoneCount };

      case 'fund-escrow':
        const fundEscrowId = args[0];
        const fundEscrow = contractState.escrows.get(fundEscrowId);
        if (!fundEscrow) return { type: 'error', value: 101 };
        if (sender !== fundEscrow.payer) return { type: 'error', value: 102 };
        if (fundEscrow.state !== 0) return { type: 'error', value: 104 };
        
        const payerBalance = contractState.stxBalances.get(sender);
        if (payerBalance < fundEscrow.totalAmount) return { type: 'error', value: 105 };
        
        // Transfer funds
        contractState.stxBalances.set(sender, payerBalance - fundEscrow.totalAmount);
        contractState.stxBalances.set('contract', 
          contractState.stxBalances.get('contract') + fundEscrow.totalAmount);
        contractState.escrowFunds.set(fundEscrowId, fundEscrow.totalAmount);
        fundEscrow.state = 1; // Funded
        return { type: 'ok', value: true };

      case 'activate-escrow':
        const activateEscrowId = args[0];
        const activateEscrow = contractState.escrows.get(activateEscrowId);
        if (!activateEscrow) return { type: 'error', value: 101 };
        if (sender !== activateEscrow.payer) return { type: 'error', value: 102 };
        if (activateEscrow.state !== 1) return { type: 'error', value: 104 };
        
        activateEscrow.state = 2; // Active
        return { type: 'ok', value: true };

      case 'complete-milestone':
        const completeEscrowId = args[0];
        const completeMilestoneId = args[1];
        const completeEscrow = contractState.escrows.get(completeEscrowId);
        if (!completeEscrow) return { type: 'error', value: 101 };
        if (sender !== completeEscrow.payee) return { type: 'error', value: 102 };
        if (completeEscrow.state !== 2) return { type: 'error', value: 104 };
        
        const completeMilestoneKey = `${completeEscrowId}-${completeMilestoneId}`;
        const completeMilestone = contractState.milestones.get(completeMilestoneKey);
        if (!completeMilestone) return { type: 'error', value: 101 };
        if (completeMilestone.isCompleted) return { type: 'error', value: 107 };
        
        completeMilestone.isCompleted = true;
        completeMilestone.completedBy = sender;
        return { type: 'ok', value: true };

      case 'approve-milestone':
        const approveEscrowId = args[0];
        const approveMilestoneId = args[1];
        const approveEscrow = contractState.escrows.get(approveEscrowId);
        if (!approveEscrow) return { type: 'error', value: 101 };
        if (sender !== approveEscrow.payer) return { type: 'error', value: 102 };
        if (approveEscrow.state !== 2) return { type: 'error', value: 104 };
        
        const approveMilestoneKey = `${approveEscrowId}-${approveMilestoneId}`;
        const approveMilestone = contractState.milestones.get(approveMilestoneKey);
        if (!approveMilestone) return { type: 'error', value: 101 };
        if (!approveMilestone.isCompleted) return { type: 'error', value: 106 };
        if (approveMilestone.isApproved) return { type: 'error', value: 107 };
        
        approveMilestone.isApproved = true;
        approveMilestone.approvedBy = sender;
        return { type: 'ok', value: true };

      case 'release-milestone-payment':
        const releaseEscrowId = args[0];
        const releaseMilestoneId = args[1];
        const releaseEscrow = contractState.escrows.get(releaseEscrowId);
        if (!releaseEscrow) return { type: 'error', value: 101 };
        if (sender !== releaseEscrow.payer && sender !== releaseEscrow.arbiter) {
          return { type: 'error', value: 102 };
        }
        if (releaseEscrow.state !== 2) return { type: 'error', value: 104 };
        
        const releaseMilestoneKey = `${releaseEscrowId}-${releaseMilestoneId}`;
        const releaseMilestone = contractState.milestones.get(releaseMilestoneKey);
        if (!releaseMilestone) return { type: 'error', value: 101 };
        if (!releaseMilestone.isApproved) return { type: 'error', value: 106 };
        if (releaseMilestone.isReleased) return { type: 'error', value: 108 };
        
        const escrowBalance = contractState.escrowFunds.get(releaseEscrowId);
        if (escrowBalance < releaseMilestone.amount) return { type: 'error', value: 105 };
        
        // Transfer funds to payee
        const payeeBalance = contractState.stxBalances.get(releaseEscrow.payee);
        contractState.stxBalances.set(releaseEscrow.payee, payeeBalance + releaseMilestone.amount);
        contractState.stxBalances.set('contract', 
          contractState.stxBalances.get('contract') - releaseMilestone.amount);
        
        contractState.escrowFunds.set(releaseEscrowId, escrowBalance - releaseMilestone.amount);
        releaseEscrow.releasedAmount += releaseMilestone.amount;
        releaseMilestone.isReleased = true;
        return { type: 'ok', value: true };

      case 'raise-dispute':
        const disputeEscrowId = args[0];
        const disputeEscrow = contractState.escrows.get(disputeEscrowId);
        if (!disputeEscrow) return { type: 'error', value: 101 };
        if (sender !== disputeEscrow.payer && sender !== disputeEscrow.payee) {
          return { type: 'error', value: 102 };
        }
        if (disputeEscrow.state !== 2) return { type: 'error', value: 104 };
        
        contractState.disputes.set(disputeEscrowId, {
          raisedBy: sender,
          reason: args[1],
          isResolved: false,
          resolution: null,
        });
        disputeEscrow.state = 4; // Disputed
        return { type: 'ok', value: true };

      case 'resolve-dispute':
        const resolveEscrowId = args[0];
        const resolveEscrow = contractState.escrows.get(resolveEscrowId);
        if (!resolveEscrow) return { type: 'error', value: 101 };
        if (sender !== resolveEscrow.arbiter) return { type: 'error', value: 102 };
        if (resolveEscrow.state !== 4) return { type: 'error', value: 104 };
        
        const dispute = contractState.disputes.get(resolveEscrowId);
        if (!dispute || dispute.isResolved) return { type: 'error', value: 107 };
        
        const refundPercentage = args[2];
        if (refundPercentage > 100) return { type: 'error', value: 109 };
        
        const balance = contractState.escrowFunds.get(resolveEscrowId);
        const refundAmount = Math.floor((balance * refundPercentage) / 100);
        const payeeAmount = balance - refundAmount;
        
        // Transfer funds
        const payerCurrent = contractState.stxBalances.get(resolveEscrow.payer);
        const payeeCurrent = contractState.stxBalances.get(resolveEscrow.payee);
        contractState.stxBalances.set(resolveEscrow.payer, payerCurrent + refundAmount);
        contractState.stxBalances.set(resolveEscrow.payee, payeeCurrent + payeeAmount);
        contractState.stxBalances.set('contract', 
          contractState.stxBalances.get('contract') - balance);
        
        contractState.escrowFunds.set(resolveEscrowId, 0);
        dispute.isResolved = true;
        dispute.resolution = args[1];
        resolveEscrow.state = 3; // Completed
        return { type: 'ok', value: true };

      default:
        return { type: 'error', value: 999 };
    }
  },

  callReadOnly(method, args) {
    switch (method) {
      case 'get-escrow':
        const escrow = contractState.escrows.get(args[0]);
        return escrow ? { type: 'some', value: escrow } : { type: 'none' };

      case 'get-milestone':
        const milestoneKey = `${args[0]}-${args[1]}`;
        const milestone = contractState.milestones.get(milestoneKey);
        return milestone ? { type: 'some', value: milestone } : { type: 'none' };

      case 'get-milestone-count':
        return contractState.escrowMilestoneCount.get(args[0]) || 0;

      case 'get-escrow-balance':
        return contractState.escrowFunds.get(args[0]) || 0;

      case 'get-dispute':
        const dispute = contractState.disputes.get(args[0]);
        return dispute ? { type: 'some', value: dispute } : { type: 'none' };

      case 'get-current-nonce':
        return contractState.escrowNonce;

      default:
        return null;
    }
  },
};

describe('Milestone-Based Escrow Contract Tests', () => {
  beforeEach(() => {
    // Reset contract state before each test
    contractState = {
      escrowNonce: 0,
      escrows: new Map(),
      milestones: new Map(),
      escrowMilestoneCount: new Map(),
      escrowFunds: new Map(),
      disputes: new Map(),
      stxBalances: new Map(),
    };
    
    // Initialize balances
    contractState.stxBalances.set(accounts.payer, 1000000);
    contractState.stxBalances.set(accounts.payee, 0);
    contractState.stxBalances.set('contract', 0);
  });

  it('should create a new escrow', () => {
    const result = contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Web development project'],
      accounts.payer
    );

    expect(result.type).toBe('ok');
    expect(result.value).toBe(1);

    const escrow = contract.callReadOnly('get-escrow', [1]);
    expect(escrow.type).toBe('some');
    expect(escrow.value.payer).toBe(accounts.payer);
    expect(escrow.value.payee).toBe(accounts.payee);
    expect(escrow.value.totalAmount).toBe(100000);
  });

  it('should add milestones to escrow', () => {
    // Create escrow
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Development'],
      accounts.payer
    );

    // Add milestone
    const result = contract.callPublic(
      'add-milestone',
      [1, 'Design phase', 30],
      accounts.payer
    );

    expect(result.type).toBe('ok');
    expect(result.value).toBe(1);

    const milestone = contract.callReadOnly('get-milestone', [1, 1]);
    expect(milestone.type).toBe('some');
    expect(milestone.value.description).toBe('Design phase');
    expect(milestone.value.amount).toBe(30000); // 30% of 100000
    expect(milestone.value.percentage).toBe(30);
  });

  it('should fund escrow', () => {
    // Create escrow
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 50000, 'Project'],
      accounts.payer
    );

    const initialBalance = contractState.stxBalances.get(accounts.payer);

    // Fund escrow
    const result = contract.callPublic('fund-escrow', [1], accounts.payer);

    expect(result.type).toBe('ok');
    expect(contractState.stxBalances.get(accounts.payer)).toBe(initialBalance - 50000);
    expect(contractState.stxBalances.get('contract')).toBe(50000);

    const balance = contract.callReadOnly('get-escrow-balance', [1]);
    expect(balance).toBe(50000);
  });

  it('should complete full milestone workflow', () => {
    // Create and setup escrow
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Project'],
      accounts.payer
    );
    contract.callPublic('add-milestone', [1, 'Phase 1', 50], accounts.payer);
    contract.callPublic('fund-escrow', [1], accounts.payer);
    contract.callPublic('activate-escrow', [1], accounts.payer);

    // Payee completes milestone
    const completeResult = contract.callPublic(
      'complete-milestone',
      [1, 1],
      accounts.payee
    );
    expect(completeResult.type).toBe('ok');

    // Payer approves milestone
    const approveResult = contract.callPublic(
      'approve-milestone',
      [1, 1],
      accounts.payer
    );
    expect(approveResult.type).toBe('ok');

    // Release payment
    const releaseResult = contract.callPublic(
      'release-milestone-payment',
      [1, 1],
      accounts.payer
    );
    expect(releaseResult.type).toBe('ok');

    // Check balances
    expect(contractState.stxBalances.get(accounts.payee)).toBe(50000);
    expect(contract.callReadOnly('get-escrow-balance', [1])).toBe(50000);
  });

  it('should prevent unauthorized milestone completion', () => {
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Project'],
      accounts.payer
    );
    contract.callPublic('add-milestone', [1, 'Phase 1', 50], accounts.payer);
    contract.callPublic('fund-escrow', [1], accounts.payer);
    contract.callPublic('activate-escrow', [1], accounts.payer);

    // Try to complete as payer (should fail)
    const result = contract.callPublic(
      'complete-milestone',
      [1, 1],
      accounts.payer
    );

    expect(result.type).toBe('error');
    expect(result.value).toBe(102); // err-unauthorized
  });

  it('should raise and resolve dispute', () => {
    // Setup
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Project'],
      accounts.payer
    );
    contract.callPublic('fund-escrow', [1], accounts.payer);
    contract.callPublic('activate-escrow', [1], accounts.payer);

    // Raise dispute
    const disputeResult = contract.callPublic(
      'raise-dispute',
      [1, 'Work not completed as agreed'],
      accounts.payer
    );
    expect(disputeResult.type).toBe('ok');

    const escrow = contract.callReadOnly('get-escrow', [1]);
    expect(escrow.value.state).toBe(4); // Disputed

    // Resolve dispute (60% refund to payer, 40% to payee)
    const resolveResult = contract.callPublic(
      'resolve-dispute',
      [1, 'Partial completion confirmed', 60],
      accounts.arbiter
    );
    expect(resolveResult.type).toBe('ok');

    expect(contractState.stxBalances.get(accounts.payer)).toBe(960000); // 1000000 - 100000 + 60000
    expect(contractState.stxBalances.get(accounts.payee)).toBe(40000);
  });

  it('should prevent milestone release without approval', () => {
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Project'],
      accounts.payer
    );
    contract.callPublic('add-milestone', [1, 'Phase 1', 50], accounts.payer);
    contract.callPublic('fund-escrow', [1], accounts.payer);
    contract.callPublic('activate-escrow', [1], accounts.payer);
    contract.callPublic('complete-milestone', [1, 1], accounts.payee);

    // Try to release without approval
    const result = contract.callPublic(
      'release-milestone-payment',
      [1, 1],
      accounts.payer
    );

    expect(result.type).toBe('error');
    expect(result.value).toBe(106); // err-milestone-not-completed
  });

  it('should handle multiple milestones', () => {
    contract.callPublic(
      'create-escrow',
      [accounts.payee, accounts.arbiter, 100000, 'Project'],
      accounts.payer
    );
    
    // Add three milestones
    contract.callPublic('add-milestone', [1, 'Design', 30], accounts.payer);
    contract.callPublic('add-milestone', [1, 'Development', 50], accounts.payer);
    contract.callPublic('add-milestone', [1, 'Testing', 20], accounts.payer);

    const count = contract.callReadOnly('get-milestone-count', [1]);
    expect(count).toBe(3);

    const milestone2 = contract.callReadOnly('get-milestone', [1, 2]);
    expect(milestone2.value.amount).toBe(50000);
  });
});