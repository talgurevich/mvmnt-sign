/**
 * GreenApiChannel
 * Sends notifications via WhatsApp using Green-API.com
 * Much simpler than Twilio - just link your WhatsApp via QR code
 */

const BaseChannel = require('./BaseChannel');

class GreenApiChannel extends BaseChannel {
  constructor() {
    super();
    this.channelName = 'whatsapp';
    this.instanceId = process.env.GREEN_API_INSTANCE_ID;
    this.apiToken = process.env.GREEN_API_TOKEN;
    this.apiUrl = process.env.GREEN_API_URL || 'https://api.green-api.com';
  }

  /**
   * Check if channel is configured
   */
  isConfigured() {
    return !!(this.instanceId && this.apiToken);
  }

  /**
   * Format phone number for Green API
   * Format: 972XXXXXXXXX@c.us
   */
  formatPhoneNumber(phone) {
    if (!phone) return null;

    // Remove all non-digit characters
    let cleaned = phone.replace(/\D/g, '');

    // Handle Israeli numbers starting with 0
    if (cleaned.startsWith('0')) {
      cleaned = '972' + cleaned.substring(1);
    }

    // Add @c.us suffix for personal chats
    return cleaned + '@c.us';
  }

  /**
   * Send a WhatsApp message via Green API
   */
  async send(recipient, notification) {
    if (!this.isConfigured()) {
      console.warn('[GreenApiChannel] Not configured - missing GREEN_API credentials');
      return { success: false, error: 'Green API channel not configured' };
    }

    const chatId = this.formatPhoneNumber(recipient.phone);
    if (!chatId) {
      return { success: false, error: 'No phone number for recipient' };
    }

    try {
      const message = this.renderMessage(notification);
      const url = `${this.apiUrl}/waInstance${this.instanceId}/sendMessage/${this.apiToken}`;

      console.log(`[GreenApiChannel] Sending to ${chatId}`);

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          chatId,
          message
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || `Green API error: ${response.status}`);
      }

      console.log(`[GreenApiChannel] Message sent, id: ${data.idMessage}`);

      return {
        success: true,
        externalId: data.idMessage,
        channel: this.channelName
      };

    } catch (error) {
      console.error('[GreenApiChannel] Send error:', error.message);
      return {
        success: false,
        error: error.message,
        channel: this.channelName
      };
    }
  }

  /**
   * Render message based on notification type
   */
  renderMessage(notification) {
    const renderers = {
      'waitlist_spot_available': this.renderWaitlistSpotAvailable,
      'birthday_today': this.renderBirthdayToday,
      'new_lead': this.renderNewLead,
      'new_trial': this.renderNewTrial,
      'trial_reminder': this.renderTrialReminder,
      'membership_expiring': this.renderMembershipExpiring,
      'new_membership': this.renderNewMembership,
      'document_signed': this.renderDocumentSigned,
      'new_order': this.renderNewOrder,
      'session_cancelled': this.renderSessionCancelled
    };

    const renderer = renderers[notification.type];
    if (!renderer) {
      return this.renderGeneric(notification);
    }

    return renderer.call(this, notification);
  }

  renderWaitlistSpotAvailable(notification) {
    const { data, recipients } = notification;
    // Get the first person in line (sorted by entry time)
    const nextInLine = recipients?.[0] || data.nextInLine || {};
    const firstName = nextInLine.name?.split(' ')[0] || nextInLine.firstName || '';
    const className = data.eventName || '';
    const date = data.sessionDate || '';
    const time = data.sessionTime || '';

    return `*עדכון משמח - התפנה מקום מרשימת המתנה!*

היי ${firstName},
התפנה מקום לאימון ${className} בתאריך ${date} ובשעה ${time}!

ניתן לשריין את המקום באפליקציה בדקות הקרובות, במידה ולא יבוצע רישום דרך האפליקציה התור יעבור להבא בתור ברשימה!
נתראה❣️`;
  }

  renderBirthdayToday(notification) {
    const { data } = notification;
    const firstName = data.firstName || data.person?.firstName || data.fullName?.split(' ')[0] || '';

    return `🎂 יום הולדת שמח ${firstName}!

מאחלים לך שנה מלאה בבריאות, אושר והצלחה!

המשפחה של MVMNT Factory 💪`;
  }

  renderNewLead(notification) {
    const { data } = notification;
    const lead = data.leads?.[0] || data.lead || {};
    const firstName = lead.firstName || lead.fullName?.split(' ')[0] || '';

    return `היי ${firstName}😊
שמחים שהשארת פרטים במובמנט עכו
מכון כושר
אימוני קבוצות
פילאטיס

על מנת שנוכל להתאים לך את התוכנית המשולמת עבורך👈🏻
*נשמח למענה בהודעה חוזרת:*
1)האם התאמנת בחצי שנה האחרונה?
2)מה המטרות שהכי חשובות לך?
3)שעות המענה הטלפוני הן מ9:00-16:00 מתי יהיה לך נוח שנחייג?
תודה רבה נתקשר בקרוב🥰`;
  }

  renderNewTrial(notification) {
    // Redirect to trial reminder - new trials now use the same format
    return this.renderTrialReminder(notification);
  }

  renderTrialReminder(notification) {
    const { data } = notification;
    const firstName = data.firstName || data.trial?.firstName || '';
    const className = data.className || data.trial?.className || '';
    const time = data.time || data.trial?.time?.substring(0, 5) || '';
    const greeting = data.greeting || 'בוקר טוב';
    const dayText = data.dayText || 'היום';

    return `היי ${firstName} ${greeting} 😊
רציתי לוודא הגעה ${dayText} לאימון ${className} בשעה ${time}
ברחוב צפירה 1 - בנייני מקס - עכו.

יש להגיע עם נעלי ספורט מגבת בקבוק מים והמון אנרגיות
נא להגיע כמה דקות לפני האימון על מנת שלא לפספס את הסבר האימון והדגשים

👈נא לאשר הגעה כאן👉

נתראה ❣️`;
  }

  renderMembershipExpiring(notification) {
    const { data } = notification;
    const member = data.member || data.members?.[0] || {};
    const firstName = member.firstName || data.firstName || member.fullName?.split(' ')[0] || '';
    const days = member.daysUntilExpiry ?? data.daysUntilExpiry ?? 0;

    // Handle special cases for today/tomorrow
    let daysText;
    if (days === 0) {
      daysText = 'היום';
    } else if (days === 1) {
      daysText = 'מחר';
    } else {
      daysText = `עוד ${days} ימים`;
    }

    return `היי ${firstName} בוקר טוב ☺️
${daysText} ייגמר לך המנוי 💪
לחדש לך אותו?`;
  }

  renderNewMembership(notification) {
    const { data } = notification;

    if (data.memberCount === 1) {
      const member = data.members[0];

      return `🎉 מנוי חדש!

${member.fullName}
${member.membershipType}
תאריך התחלה: ${member.formattedStartDate}
טלפון: ${member.phone || 'לא צוין'}

ברוכים הבאים למשפחה!`;
    }

    const membersList = data.members.slice(0, 5).map(m => {
      return `• ${m.fullName} | ${m.membershipType}`;
    }).join('\n');

    return `🎉 ${data.memberCount} מנויים חדשים!

${membersList}${data.members.length > 5 ? `\n...ועוד ${data.members.length - 5}` : ''}

ברוכים הבאים!`;
  }

  renderDocumentSigned(notification) {
    const { data } = notification;

    return `✍️ מסמך נחתם!

${data.customerName} חתם/ה על המסמך:
${data.templateName}

חותם: ${data.signerName}
תאריך: ${data.signedAt}`;
  }

  renderNewOrder(notification) {
    const { data } = notification;

    const itemsList = data.items.map(item =>
      `• ${item.name} - ${item.color} - ${item.size} x${item.quantity} (${item.total}₪)`
    ).join('\n');

    return `🛍️ הזמנה חדשה!

לקוח: ${data.customerName}

פריטים:
${itemsList}

סה"כ: ${data.totalAmount}₪`;
  }

  renderSessionCancelled(notification) {
    const { data } = notification;
    const firstName = data.firstName || '';
    const className = data.className || '';
    const date = data.formattedDate || data.date || '';
    const time = data.time || '';

    return `היי ${firstName} לתשומת ליבך❣
השיעור ${className} בתאריך ${date} בשעה ${time} בוטל🙏🏻`;
  }

  renderGeneric(notification) {
    return `📬 התראה חדשה

סוג: ${notification.type}
${JSON.stringify(notification.data, null, 2).substring(0, 500)}`;
  }
}

module.exports = GreenApiChannel;
