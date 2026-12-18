import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardPriorityActions } from './dashboardPriorityActions';

describe('dashboardPriorityActions', () => {
  it('consolidates and sorts upcoming bills, budget alerts, velocity spikes, and anomalies by severity', () => {
    const actions = buildDashboardPriorityActions({
      upcomingPayments: [
        { id: 'd1', name: 'KPR Mandiri', type: 'debt', amount: 4500000, daysLeft: 0 },
        { id: 'd2', name: 'Kartu Kredit BCA', type: 'credit', amount: 1800000, daysLeft: 4 },
      ],
      budgetAlerts: [
        { category: 'Makan & Minum', limit: 2000000, spent: 2250000, percentage: 113 },
        { category: 'Transportasi', limit: 1000000, spent: 920000, percentage: 92 },
      ],
      velocityAlerts: [
        {
          category: 'Kopi & Jajan',
          recent7dCount: 7,
          historicalWeeklyAvgCount: 2.5,
          recent7dTotalAmount: 350000,
          frequencyMultiplier: 2.8,
        },
      ],
      spendingAnomalies: [
        {
          category: 'Belanja Online',
          currentMonthAmount: 2400000,
          historicalAverage: 1200000,
          deviationPercent: 100,
        },
      ],
    });

    assert.equal(actions.length, 6);
    // Critical items come first: due today bill -> overbudget category
    assert.equal(actions[0].kind, 'upcoming_payment');
    assert.equal(actions[0].severity, 'critical');
    assert.equal(actions[1].kind, 'budget_alert');
    assert.equal(actions[1].severity, 'critical');
    // Warnings follow in priority order
    assert.equal(actions[2].kind, 'upcoming_payment');
    assert.equal(actions[2].severity, 'warning');
    assert.equal(actions[3].kind, 'budget_alert');
    assert.equal(actions[3].severity, 'warning');
    assert.equal(actions[4].kind, 'velocity_7d');
    assert.equal(actions[5].kind, 'spending_anomaly');
  });

  it('returns an empty list cleanly when there are no urgent alerts', () => {
    const actions = buildDashboardPriorityActions({
      upcomingPayments: [],
      budgetAlerts: [],
      velocityAlerts: [],
      spendingAnomalies: [],
    });
    assert.deepEqual(actions, []);
  });
});
