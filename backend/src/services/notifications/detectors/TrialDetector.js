/**
 * TrialDetector
 * Sends personalized trial reminders to leads
 * - Morning sessions (before 14:00): Reminder sent at 20:00 evening before
 * - Evening sessions (14:00+): Reminder sent at 10:00 same day
 */

const BaseDetector = require('./BaseDetector');
const arboxService = require('../../arboxService');

class TrialDetector extends BaseDetector {
  constructor(stateManager) {
    super(stateManager);
    this.eventType = 'trial_notifications';
    // Session time cutoff: before 14:00 = morning, 14:00+ = evening
    this.morningCutoffHour = 14;
    // Send times (Israel time)
    this.eveningReminderHour = 20;  // 8 PM - for next day morning sessions
    this.morningReminderHour = 10;  // 10 AM - for same day evening sessions
    // Run window: 10 minutes around the reminder times
    this.runMinuteWindow = 10;
  }

  /**
   * Get current Israel time
   */
  getIsraelTime() {
    const israelTime = new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' });
    return new Date(israelTime);
  }

  /**
   * Check if a session is a morning session (before 14:00)
   */
  isMorningSession(timeStr) {
    const hour = parseInt(timeStr.split(':')[0], 10);
    return hour < this.morningCutoffHour;
  }

  /**
   * Check if we're in the evening reminder window (20:00-20:10)
   */
  isEveningReminderWindow() {
    const israelDate = this.getIsraelTime();
    const hour = israelDate.getHours();
    const minute = israelDate.getMinutes();
    return hour === this.eveningReminderHour && minute < this.runMinuteWindow;
  }

  /**
   * Check if we're in the morning reminder window (10:00-10:10)
   */
  isMorningReminderWindow() {
    const israelDate = this.getIsraelTime();
    const hour = israelDate.getHours();
    const minute = israelDate.getMinutes();
    return hour === this.morningReminderHour && minute < this.runMinuteWindow;
  }

  /**
   * Get tomorrow's date as YYYY-MM-DD
   */
  getTomorrowDate() {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  }

  /**
   * Get today's date as YYYY-MM-DD
   */
  getTodayDate() {
    return new Date().toISOString().split('T')[0];
  }

  /**
   * Fetch trials for the next 2 days
   */
  async fetchTrialsData() {
    const today = new Date();
    const endDate = new Date();
    endDate.setDate(today.getDate() + 2);

    const fromDate = today.toISOString().split('T')[0];
    const toDate = endDate.toISOString().split('T')[0];

    console.log(`[${this.eventType}] Fetching trials from ${fromDate} to ${toDate}`);

    const trials = await arboxService.getTrials(fromDate, toDate);

    if (!Array.isArray(trials) || trials.length === 0) {
      console.log(`[${this.eventType}] No trials found`);
      return [];
    }

    console.log(`[${this.eventType}] Found ${trials.length} trials`);

    return trials.map(trial => ({
      id: trial.id,
      userId: trial.user_fk,
      firstName: trial.first_name || '',
      lastName: trial.last_name || '',
      fullName: `${trial.first_name || ''} ${trial.last_name || ''}`.trim(),
      phone: trial.phone || '',
      email: trial.email || '',
      date: trial.date,
      time: trial.time,
      className: trial.name,
      coach: trial.coach,
      coachPhone: trial.coach_phone,
      location: trial.location,
      status: trial.status,
      checkedIn: trial.checked_in === 1,
      source: trial.bs_name,
      scheduleId: trial.schedule_id,
      createdAt: trial.created_at
    }));
  }

  /**
   * Detect trials needing reminders based on time windows
   */
  async detect() {
    const notifications = [];

    const israelTime = this.getIsraelTime();
    const isEveningWindow = this.isEveningReminderWindow();
    const isMorningWindow = this.isMorningReminderWindow();

    console.log(`[${this.eventType}] Israel time: ${israelTime.toLocaleTimeString('he-IL')}`);
    console.log(`[${this.eventType}] Evening window (20:00): ${isEveningWindow}, Morning window (10:00): ${isMorningWindow}`);

    // Only run during reminder windows
    if (!isEveningWindow && !isMorningWindow) {
      console.log(`[${this.eventType}] Outside reminder windows - skipping`);
      return notifications;
    }

    const currentTrials = await this.fetchTrialsData();
    if (currentTrials.length === 0) {
      return notifications;
    }

    // Get stored state
    const entityKey = 'trial_reminders';
    const previousState = await this.stateManager.getPreviousState(this.eventType, entityKey);
    const remindersSent = previousState?.state_data?.remindersSent || [];

    const today = this.getTodayDate();
    const tomorrow = this.getTomorrowDate();

    let trialsToNotify = [];

    if (isEveningWindow) {
      // Evening window: Send reminders for TOMORROW's MORNING sessions
      console.log(`[${this.eventType}] Evening window - looking for tomorrow (${tomorrow}) morning sessions`);

      trialsToNotify = currentTrials.filter(trial => {
        // Must be tomorrow
        if (trial.date !== tomorrow) return false;
        // Must be morning session (before 14:00)
        if (!this.isMorningSession(trial.time)) return false;
        // Must not already have reminder sent
        if (remindersSent.includes(trial.id)) return false;
        return true;
      }).map(trial => ({
        ...trial,
        reminderType: 'evening',  // Sent in evening for tomorrow
        greeting: 'ערב טוב',
        dayText: 'מחר'
      }));
    }

    if (isMorningWindow) {
      // Morning window: Send reminders for TODAY's EVENING sessions
      console.log(`[${this.eventType}] Morning window - looking for today (${today}) evening sessions`);

      trialsToNotify = currentTrials.filter(trial => {
        // Must be today
        if (trial.date !== today) return false;
        // Must be evening session (14:00 or later)
        if (this.isMorningSession(trial.time)) return false;
        // Must not already have reminder sent
        if (remindersSent.includes(trial.id)) return false;
        return true;
      }).map(trial => ({
        ...trial,
        reminderType: 'morning',  // Sent in morning for today
        greeting: 'בוקר טוב',
        dayText: 'היום'
      }));
    }

    console.log(`[${this.eventType}] Found ${trialsToNotify.length} trials needing reminder`);

    // Create one notification per trial
    for (const trial of trialsToNotify) {
      console.log(`[${this.eventType}] Creating reminder for ${trial.fullName} - ${trial.className} on ${trial.date} ${trial.time} (${trial.reminderType})`);

      notifications.push({
        type: 'trial_reminder',
        eventType: this.eventType,
        entityId: `trial_${trial.id}`,
        entityKey: `trial_reminder_${trial.id}_${Date.now()}`,
        recipients: [trial],
        data: {
          trial: trial,
          firstName: trial.firstName,
          fullName: trial.fullName,
          className: trial.className,
          time: trial.time?.substring(0, 5),
          date: trial.date,
          phone: trial.phone,
          greeting: trial.greeting,
          dayText: trial.dayText,
          reminderType: trial.reminderType
        },
        metadata: {
          detectedAt: new Date().toISOString(),
          reminderType: trial.reminderType
        }
      });

      // Track that we sent this reminder
      remindersSent.push(trial.id);
    }

    // Save state
    await this.stateManager.saveState(
      this.eventType,
      'trial_reminders',
      entityKey,
      {
        remindersSent: remindersSent,
        lastChecked: new Date().toISOString()
      }
    );

    return notifications;
  }
}

module.exports = TrialDetector;
