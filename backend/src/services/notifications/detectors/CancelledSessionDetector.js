/**
 * CancelledSessionDetector
 * Detects when sessions are cancelled and notifies registered users
 * Sends personalized message to each person registered for the cancelled session
 */

const BaseDetector = require('./BaseDetector');
const arboxService = require('../../arboxService');

class CancelledSessionDetector extends BaseDetector {
  constructor(stateManager) {
    super(stateManager);
    this.eventType = 'cancelled_session_notifications';
  }

  /**
   * Format date as dd-mm-YYYY for Arbox API
   */
  formatDateForArbox(date) {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  }

  /**
   * Format date for display in Hebrew
   */
  formatDateHebrew(dateStr) {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('he-IL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
  }

  /**
   * Fetch schedule with registrations
   */
  async fetchScheduleData() {
    const today = new Date();
    const endDate = new Date();
    endDate.setDate(today.getDate() + 7); // Check next 7 days

    console.log(`[${this.eventType}] Fetching schedule from ${today.toISOString().split('T')[0]} to ${endDate.toISOString().split('T')[0]}`);

    try {
      // Fetch schedule with user registrations
      const response = await arboxService.client.request({
        method: 'GET',
        url: '/schedule',
        data: {
          from: this.formatDateForArbox(today),
          to: this.formatDateForArbox(endDate),
          bookings: true,
          users: true // Request user data for registrations
        }
      });

      const scheduleData = response.data?.data || response.data || [];
      console.log(`[${this.eventType}] Found ${scheduleData.length} sessions`);

      return scheduleData;
    } catch (error) {
      console.error(`[${this.eventType}] Error fetching schedule:`, error.message);
      return [];
    }
  }

  /**
   * Fetch registrations for a specific session
   */
  async fetchSessionRegistrations(scheduleId) {
    try {
      const response = await arboxService.client.get(`/schedule/${scheduleId}/users`);
      return response.data || [];
    } catch (error) {
      console.error(`[${this.eventType}] Error fetching registrations for session ${scheduleId}:`, error.message);
      return [];
    }
  }

  /**
   * Detect cancelled sessions and notify registered users
   */
  async detect() {
    const notifications = [];

    const scheduleData = await this.fetchScheduleData();
    if (scheduleData.length === 0) {
      return notifications;
    }

    // Get stored state (previously seen sessions and their cancelled status)
    const entityKey = 'cancelled_sessions';
    const previousState = await this.stateManager.getPreviousState(this.eventType, entityKey);
    const previousSessionStates = previousState?.state_data?.sessionStates || {};
    const notifiedCancellations = previousState?.state_data?.notifiedCancellations || [];

    const currentSessionStates = {};

    // Check each session
    for (const session of scheduleData) {
      const sessionId = session.id;
      const sessionKey = `${sessionId}_${session.date}`;

      // Store current state
      currentSessionStates[sessionKey] = {
        isCancelled: session.isCancelled || false,
        name: session.name,
        date: session.date,
        time: session.startTime?.substring(0, 5)
      };

      // Check if this session is newly cancelled
      const wasCancelled = previousSessionStates[sessionKey]?.isCancelled || false;
      const isCancelled = session.isCancelled || false;

      if (isCancelled && !wasCancelled && !notifiedCancellations.includes(sessionKey)) {
        console.log(`[${this.eventType}] Session cancelled: ${session.name} on ${session.date} at ${session.startTime}`);

        // Get users registered for this session
        let registeredUsers = session.users || [];

        // If users not included in response, try to fetch them
        if (registeredUsers.length === 0 && session.bookings > 0) {
          registeredUsers = await this.fetchSessionRegistrations(sessionId);
        }

        console.log(`[${this.eventType}] Found ${registeredUsers.length} users registered for cancelled session`);

        // Create notification for each registered user
        for (const user of registeredUsers) {
          const firstName = user.first_name || user.firstName || '';
          const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim();

          notifications.push({
            type: 'session_cancelled',
            eventType: this.eventType,
            entityId: `cancelled_${sessionKey}_${user.id || user.user_fk}`,
            entityKey: `cancelled_${sessionKey}_${user.id || user.user_fk}_${Date.now()}`,
            recipients: [user],
            data: {
              firstName: firstName,
              fullName: fullName,
              className: session.name,
              date: session.date,
              formattedDate: this.formatDateHebrew(session.date),
              time: session.startTime?.substring(0, 5),
              sessionId: sessionId,
              phone: user.phone || user.phoneNumber || ''
            },
            metadata: {
              detectedAt: new Date().toISOString(),
              sessionId: sessionId
            }
          });
        }

        // Mark as notified
        notifiedCancellations.push(sessionKey);
      }
    }

    // Save state
    await this.stateManager.saveState(
      this.eventType,
      'cancelled_sessions',
      entityKey,
      {
        sessionStates: currentSessionStates,
        notifiedCancellations: notifiedCancellations,
        lastChecked: new Date().toISOString()
      }
    );

    return notifications;
  }
}

module.exports = CancelledSessionDetector;
