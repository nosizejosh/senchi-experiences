import { isActivityId, type ActivityActorKind, type ActivityKind, type ActivityOutcome } from './activity'

/** The event log in staff's words (#990, D402): what the booking's history and the Activity pages say */

export interface TimelineKeys { payment: string | null, notice: string | null, job: string | null, run: string | null, request: string | null }
export interface TimelineEntry {
  at: string
  kind: ActivityKind | 'note'
  action: string
  outcome: ActivityOutcome
  by: string | null
  details: Record<string, unknown> | null
  change: Array<{ field: string, before?: string | number | boolean | null, after?: string | number | boolean | null, kept?: false }> | null
  /** A note staff wrote; never in the log itself */
  note: string | null
  /** Null on what was written before the log began */
  keys: TimelineKeys | null
}

export const ACTIVITY_KIND_WORDS: Record<ActivityKind | 'note', { label: string, icon: string }> = {
  booking: { label: 'Booking', icon: 'i-lucide-calendar' },
  money: { label: 'Money', icon: 'i-lucide-banknote' },
  partner: { label: 'Partners', icon: 'i-lucide-store' },
  message: { label: 'Messages', icon: 'i-lucide-message-square' },
  product: { label: 'Products', icon: 'i-lucide-package' },
  settings: { label: 'Settings', icon: 'i-lucide-settings' },
  team: { label: 'Team', icon: 'i-lucide-users' },
  access: { label: 'Who looked', icon: 'i-lucide-eye' },
  system: { label: 'The site', icon: 'i-lucide-server' },
  note: { label: 'Notes', icon: 'i-lucide-sticky-note' }
}

const ACTION: Record<string, string> = {
  'booking.submitted': 'Booked', 'booking.quoted': 'Quote saved', 'booking.requoted': 'Quote changed', 'booking.price_adjusted': 'Price changed', 'booking.stop_added': 'Stop added', 'booking.stop_removed': 'Stop taken off', 'booking.date_changed': 'Date changed', 'booking.message_sent': 'Sent to the guest', 'booking.refund_override': 'Terms set aside', 'payment.checkout_started': 'Checkout opened',
  'booking.move_asked': 'Guest asked to move a stop (weather)', 'booking.move_accepted': 'Weather move: yes', 'booking.move_declined': 'Weather move: no', 'booking.weather_kept': 'Guest kept the time (weather)', 'partner.move_told': 'Told about a weather move',
  'booking.weather_change_asked': 'Guest asked for a weather change', 'booking.weather_change_accepted': 'Weather change: a yes', 'booking.weather_change_declined': 'Weather change: a no', 'booking.weather_change_ended': 'Weather change ended', 'partner.change_told': 'Told about a weather change', 'payment.weather_change_refund': 'Weather change refund sent', 'payment.weather_change_late_refund': 'Late weather change payment sent back',
  'booking.confirmed': 'Confirmed', 'booking.paid': 'Paid in full', 'booking.expired': 'Let go', 'booking.cancelled': 'Cancelled',
  'booking.company_set': 'Company named', 'booking.company_removed': 'Company taken off', 'invoice.issued': 'Invoice issued', 'invoice.voided': 'Invoice voided', 'booking.on_credit': 'On credit', 'booking.transfer_recorded': 'Bank transfer recorded', 'booking.transfer_reversed': 'Bank transfer reversed', 'booking.transfer_paid_back': 'Bank transfer paid back', 'booking.charge_shares_listed': 'Shares of the charge put on the payout list', 'booking.charge_shares_taken_off': 'Shares of the charge taken off the payout list', 'invoice.sent': 'Invoice emailed', 'invoice.reminded': 'Reminder to the company',
  'booking.terms_accepted': 'Terms agreed', 'partner.ask_told': 'Partner asked', 'booking.line_accepted': 'Partner said yes', 'booking.line_declined': 'Partner said no',
  'booking.line_timed_out': 'Partner didn\'t answer in time', 'booking.payment_refunded': 'Payment going back', 'payment.received': 'Payment received', 'payment.refund_requested': 'Refund asked',
  'payment.refund_not_started': 'Refund didn\'t start', 'payment.refund_unclear': 'Refund asked, no clear answer from Paystack: being checked', 'payment.refund_found': 'Refund found at Paystack', 'payment.mismatch': 'Payment didn\'t match',
  'payment.refund_processed': 'Refund paid out', 'payment.refund_failed': 'Refund failed', 'payment.notice_mismatch': 'Paystack notice didn\'t match', 'refund_requested': 'Refund asked',
  'payment.attention_resolved': 'Money problem sorted', 'payment.reconciliation_problems': 'Daily check found a problem', 'payment.reconciliation_failed': 'Daily check failed',
  'booking.split': 'Bill split', 'booking.share_covered': 'A share covered', 'booking.share_dropped': 'Someone dropped out', 'booking.split_refunded': 'Shares sent back', 'booking.organiser_reward': 'The organiser\'s place made free', 'booking.payers_reminded': 'Payers reminded',
  'booking.in_stay_on_credit': 'Order put on credit', 'booking.in_stay_refused': 'Order refused', 'booking.in_stay_cancelled': 'Order cancelled', 'booking.in_stay_moved': 'Order moved', 'partner.in_stay_told': 'Partner told of an order', 'partner.in_stay_moved': 'Partner told an order moved', 'partner.in_stay_off': 'Partner told an order is off', 'in_stay_order_late': 'Host reminded of an order', 'push_in_stay_order': 'Host told of an order', 'push_in_stay_change': 'Host told of a change to an order',
  'gift_card.spent': 'Gift card spent', 'referral.code_issued': 'Referral code made', 'referral.rewarded': 'Referrer rewarded', 'referral.not_rewarded': 'No referral reward', 'affiliate.earned': 'Affiliate share', 'rating.given': 'Rated by the guest', 'rating.reply_drafted': 'Answer to a guest\'s words drafted', 'rating.reply_ready': 'Answer to a guest approved, ready to copy', 'rating.reply_sent': 'Answer to a guest marked as sent', 'rating.reply_asked_again': 'Answer to a guest asked for again', 'rating.google_link_changed': 'Google review link changed',
  // Messages, by their own names (docs/code/58-whatsapp.md); push reminders to a guest's phone
  'booking_details': 'Booking sent to the guest', 'quote_ready': 'Quote sent to the guest', 'payment_receipt': 'Receipt for a payment', 'refund_receipt': 'Receipt for a refund', 'split_reminder': 'Reminder of a share to pay', 'weather_update': 'Weather news to the guest', 'weather_alert': 'Weather warning to the guest', 'weather_move_answer': 'Answer to a weather move sent',
  'booking_received': 'Guest told we have the booking', 'booking_confirmed': 'Guest told it is confirmed', 'booking_cancelled': 'Guest told it is cancelled', 'balance_due': 'Reminder of the balance', 'trip_reminder': 'Reminder of the trip', 'trip_today': 'Message on the morning', 'review_request': 'Asked how it was', 'come_back': 'Come-back message', 'come_back.queued': 'Come-back messages on their way', 'come_back.dropped': 'Come-back message not sent after all', 'come_back.replied': 'Replied to a come-back message: no more of them',
  'partner_ask': 'Partner asked by message', 'in_stay_partner': 'Partner told of an order', 'in_stay_moved': 'Partner told an order moved', 'in_stay_off': 'Partner told an order is off', 'partner_booking': 'Partner told of the booking', 'partner_reconfirm': 'Partner reminded', 'partner_cancelled': 'Partner told it is cancelled', 'partner_move': 'Partner asked about a weather move', 'partner_change': 'Partner asked about a weather change', 'push_trip': 'Reminder of the trip, on their phone', 'push_balance': 'Reminder of the balance, on their phone',
  // Team, products and what a host sets (Settings → Activity, #991)
  'team.invited': 'Invited someone', 'team.invitation_cancelled': 'Invitation cancelled', 'team.invitation_declined': 'An invitation was declined', 'team.joined': 'Joined the team', 'team.left': 'Left the team', 'team.role_changed': 'Role changed',
  'product.create': 'Product added', 'product.update': 'Product changed', 'product.publish': 'Put on sale', 'product.unpublish': 'Taken off sale', 'product.draft': 'Back to a draft',
  'ride.terms_changed': 'What trips cost changed', 'ride.terms_asked': 'New trip prices sent to 82Brands', 'ride.terms_accepted': 'Trip prices taken', 'ride.terms_declined': 'Trip prices turned down', 'ride.platform_told': '82Brands told of trip prices to look at', 'ride.owner_told': 'Car owner told about its trip prices',
  'ride.car_chosen': 'Car chosen for a ride', 'ride.car_asked': 'Guest asked about a smaller car', 'ride.car_agreed': 'Guest said yes to a smaller car', 'ride.car_refused': 'Guest said no to a smaller car', 'ride.car_cant_go_emailed': 'Car owner told their car can\'t go', 'ride.car_answer_emailed': 'Car owner told the guest\'s answer',
  'vehicle.added': 'Car added', 'vehicle.changed': 'Car changed', 'vehicle.asked': 'Change to a car sent to 82Brands', 'vehicle.retired': 'Car taken off the list', 'vehicle.paper_added': 'Car\'s paper added', 'vehicle.paper_removed': 'Car\'s paper taken off', 'vehicle.paper_checked': 'Car\'s paper checked', 'vehicle.paper_refused': 'Car\'s paper sent back', 'vehicle.photo_added': 'Photo of a car added', 'vehicle.photo_removed': 'Photo of a car taken off', 'vehicle.accepted': '82Brands said yes to a car', 'vehicle.declined': '82Brands said no to a change to a car', 'vehicle.platform_told': '82Brands told of cars to check', 'vehicle.owner_told': 'Owner told about a car', 'fleet.types_changed': 'Types of vehicle changed', 'fleet.areas_changed': 'Areas changed',
  'schedule.rule.add': 'Start times added', 'schedule.rule.remove': 'Start times taken off', 'schedule.exception.set': 'A day changed', 'schedule.exception.remove': 'A day put back', 'schedule.partner_days': 'Days and times changed', 'schedule.partner_closed': 'Dates closed', 'schedule.partner_opened': 'A date opened again',
  'partner.booking_off': 'Off for the partner too', 'partner.booking_moved': 'Moved for the partner too', 'listing.withdrawn': 'Taken back by the partner', 'listing.submitted': 'Experience sent to the host', 'listing.accepted': 'Experience accepted', 'listing.changes': 'Changes asked for', 'listing.declined': 'Experience declined', 'listing.photo_added': 'Photo added',
  'trail.save': 'Trail saved', 'trail.publish': 'Trail published', 'trail.unpublish': 'Trail taken down',
  'partner.create': 'Partner added', 'partner.update': 'Partner changed', 'partner.paper_copy_changed': 'Whether a partner\'s paper agreement needs a copy changed', 'partner_check.add': 'Partner check recorded', 'partner_check.archive': 'Partner check taken off', 'partner.answer_hours_changed': 'Answering hours changed',
  'payout.marked_paid': 'Payout marked paid', 'payout.recipient_registered': 'Mobile money for payouts set', 'payout.account_told': 'Told that the payout account changed', 'payout.statement_sent': 'Statement sent',
  'company.added': 'Company added', 'company.saved': 'Company changed', 'company.credit_set': 'Credit terms set', 'company.credit_removed': 'Credit terms taken off', 'company.card_added': 'Company rates added', 'company.card_changed': 'Company rates changed', 'company.link_made': 'Company link made', 'company.link_ended': 'Company link ended',
  'affiliate.added': 'Affiliate added', 'affiliate.changed': 'Affiliate changed', 'affiliate.paid': 'Affiliate paid',
  'around.reported': 'Someone reported in People around', 'around.report_read': 'A People around report read', 'around.report_settled': 'A People around report settled',
  'rules.settings_changed': 'Rules changed', 'places.fell_back': 'A map company didn\'t answer: our own list did', 'rules.measured': 'Rules measured', 'rules.playbook_task': 'A rule was crossed', 'rules.playbook_done': 'Done for a rule', 'rules.playbook_failed': 'Not done for a rule: it didn\'t work', 'rules.playbook_declined': 'A rule\'s task declined', 'rules.playbook_undone': 'Undone, for a rule', 'rules.playbook_over': 'Back inside a rule\'s limit', 'rules.approval_asked': 'A yes asked for', 'rules.approval_approved': 'Approved, and done', 'rules.approval_failed': 'Approved, and didn\'t work', 'rules.approval_unsure': 'Approved, and may have been done', 'rules.approval_declined': 'Not approved', 'rules.approval_edited': 'Changed before a yes', 'rules.approval_expired': 'Ran out before a yes', 'rules.approval_withdrawn': 'Nothing left to approve', 'rules.approval_shown_again': 'Changed since it was asked: shown again', 'rules.entries_saved': 'Costs, cash or ad spend entered', 'rules.entry_removed': 'A cost, balance or ad spend taken off', 'rules.ad_campaign_logged': 'Ad campaign logged', 'rules.ad_campaign_refused': 'Ad campaign refused: too few ratings', 'rules.ad_campaign_ad_set': 'Ad campaign\'s ad set named', 'rules.ad_campaign_ended': 'Ad campaign ended', 'rules.ad_spend_read': 'Ad spend read from Meta', 'risk.plan_loaded': 'The plan\'s risks loaded', 'risk.added': 'Risk added', 'risk.changed': 'Risk changed', 'risk.reviewed': 'Risk reviewed', 'risk.closed': 'Risk closed', 'risk.opened': 'Risk opened again', 'risk.paper_added': 'Licence, registration or filing added', 'risk.paper_changed': 'Licence, registration or filing changed', 'risk.paper_renewed': 'Licence, registration or filing renewed', 'risk.paper_closed': 'Licence, registration or filing closed', 'risk.paper_opened': 'Licence, registration or filing opened again', 'risk.task_opened': 'A review or a renewal is due', 'risk.task_done': 'A review or a renewal done', 'corrective.opened': 'Corrective action opened', 'corrective.seen_again': 'The same failure again', 'corrective.recurred': 'It came back: corrective action opened again', 'corrective.contained': 'Failure contained', 'corrective.cause_found': 'Cause found', 'corrective.corrected': 'Put right', 'corrective.prevented': 'Closed, with something lasting changed', 'corrective.check_asked': 'Asked whether a fix held', 'corrective.held': 'The fix held', 'corrective.left_out': 'Nothing had happened: a corrective action is over', 'corrective.cause_review_opened': 'One cause, too many times', 'corrective.cause_review_done': 'A cause looked at', 'brand.saved': 'Brand saved', 'brand.switched_on': 'Brand switched on', 'brand.switched_off': 'Brand switched off', 'brand.invoice_issued': 'Brand add-on invoiced', 'brand.invoice_paid': 'Brand add-on paid', 'brand.invoice_voided': 'Brand add-on invoice voided', 'org.logo_set': 'Logo changed', 'kind_changed': 'What the business may do changed', 'host_requested': 'Asked to be a host', 'created_by_platform': 'Business added',
  'payout.list_built': 'Payout list made', 'payout.sent': 'Payout sent', 'payout.paid': 'Payout arrived', 'payout.failed': 'Payout failed', 'payout.awaiting_otp': 'Payout waiting for its code', 'payout.otp_finalize': 'Payout\'s code given', 'payout.otp_resent': 'New code asked for a payout',
  'whatsapp.chat_read': 'WhatsApp chat read', 'whatsapp.chat_reply': 'WhatsApp chat answered', 'whatsapp.chat_done': 'WhatsApp chat closed', 'whatsapp.chat_to_person': 'WhatsApp chat passed to a person', 'payout.paid_at_checkout': 'Paid out at checkout', 'schedule.host_told': 'Host told of changed days', 'listing.host_told': 'Host told of an experience', 'listing.partner_told': 'Partner told about their experience',
  'channel.added': 'Outside calendar added', 'channel.changed': 'Outside calendar changed', 'channel.removed': 'Outside calendar taken off', 'clash.handled': 'Double booking dealt with', 'rules.host_settings_cleared': 'Rules put back to the platform\'s',
  'in_stay.menu_set': 'In-stay menu changed', 'in_stay.unit_set': 'Card for a flat changed', 'in_stay.code_changed': 'Card for a flat made again',
  'application.submitted': 'Application sent', 'application.approved': 'Application approved', 'application.changes': 'Changes asked for on the application', 'application.declined': 'Application declined',
  'organiser.trip_opened': 'Trip opened to join', 'organiser.trip_changed': 'Trip to join changed', 'organiser.trip_closed': 'Trip closed to new people', 'organiser.numbers_read': 'Travellers\' numbers read', 'organiser.paused': 'Organiser paused', 'organiser.unpaused': 'Organiser opened again', 'organiser.told': 'Organiser told',
  'group.join_changed': 'Who can join a shared plan changed', 'group.let_in': 'Someone let in to a shared plan', 'group.not_this_time': 'Someone not let in to a shared plan', 'group.taken_out': 'Someone taken out of a shared plan', 'group.allowed_again': 'Someone may ask to join a shared plan again',
  // Only 82Brands reads these (#1036): System → Activity
  'auth.sign-in.email': 'Sign-in', 'auth.sign-up.email': 'Account made', 'auth.forget-password': 'New password asked for', 'auth.request-password-reset': 'New password asked for', 'auth.reset-password': 'New password set', 'auth.change-email': 'Email changed', 'auth.change-password': 'Password changed',
  'auth.two-factor.verify-totp': 'Two-step code', 'auth.two-factor.verify-backup-code': 'Two-step backup code', 'auth.two-factor.enable': 'Two-step sign-in turned on', 'auth.two-factor.disable': 'Two-step sign-in turned off', 'user.remove': 'Account removed',
  'ops.token_made': 'Token made for a desk outside the app', 'ops.token_revoked': 'Token of a desk revoked', 'ops.called': 'A desk outside the app called', 'ops.refused': 'A desk outside the app refused', 'ops.failed': 'A desk\'s call failed',
  'ops.draft_left': 'A desk left a draft', 'ops.draft_used': 'A desk\'s draft used', 'ops.draft_dropped': 'A desk\'s draft dropped',
  'ai.answered': 'An AI desk answered', 'ai.task_left': 'An AI desk left work for a person', 'ai.task_done': 'An AI desk\'s work done',
  'application.owner_told': 'Applicant told', 'application.platform_told': '82Brands told of an application', 'application.removed': 'Application removed',
  'codes.settings_changed': 'Code settings changed', 'concierge.settings_changed': 'Concierge settings changed', 'taxes.settings_changed': 'Tax settings changed', 'split.settings.update': 'Split payment settings changed', 'suggestions.weights.update': 'Suggestion weights changed', 'theme.publish': 'Theme published',
  'concierge.conversation_read': 'Conversation with the concierge read', 'help.questions_read': 'Questions to Help read', 'whatsapp.templates_sent': 'WhatsApp templates sent for approval',
  'gift_card.checkout_started': 'Gift card checkout opened', 'gift_card.issued': 'Gift card issued', 'gift_card.sent': 'Gift card sent', 'gift_card.refund_back': 'Refund put back on a gift card', 'gift_card.buyer_refund': 'Gift card refunded to its buyer', 'gift_card.buyer_refund_found': 'Gift card refund to its buyer found', 'gift_card.sales_alert': 'Gift card sales alert',
  'guest.gift_cards_forgotten': 'Guest\'s gift cards forgotten', 'guest.whatsapp_chat_forgotten': 'Guest\'s WhatsApp chat forgotten',
  'founding.invited': 'Founding guest invited', 'host_charge.written_off': 'Host\'s charge written off', 'hunt.opened': 'Hunt opened', 'hunt.stopped': 'Hunt stopped', 'hunt_ticket.opened': 'Public hunt put on sale', 'hunt_ticket.going': 'Public hunt goes ahead', 'hunt_ticket.short': 'Too few players for a public hunt', 'hunt_ticket.moved': 'Public hunt moved to its second day', 'hunt_ticket.refunded': 'Public hunt refunded', 'hunt_ticket.called_off': 'Public hunt called off', 'hunt_ticket.asked_back': 'Guest asked for their money back after their hunt moved', 'hunt_ticket.kept': 'Guest keeps their hunt ticket after all', 'hunt_ticket': 'Guest told about their hunt',
  'sponsor.added': 'Sponsor added', 'sponsor.changed': 'Sponsor changed', 'sponsor.switched_on': 'Sponsor switched on', 'sponsor.switched_off': 'Sponsor switched off', 'sponsor.put_on': 'Sponsor put on a hunt', 'sponsor.taken_off': 'Sponsor taken off a hunt', 'sponsor.paid': 'Sponsor\'s money arrived', 'sponsor.billing_saved': 'Sponsor\'s billing details saved', 'sponsor.invoice_issued': 'Invoice raised for a hunt\'s sponsor', 'sponsor.invoice_voided': 'Sponsor\'s invoice voided', 'sponsor.report_made': 'Sponsor\'s report made', 'profile.photo_set': 'Profile photo set', 'profile.photo_removed': 'Profile photo removed', 'booking.refunded': 'Refunded in full',
  'testlab.pay.export': 'Testers\' pay list downloaded', 'testlab.pay.update': 'Tester\'s pay changed', 'testlab.plan.load': 'Test plans loaded', 'testlab.report.accept': 'Tester\'s report accepted', 'testlab.report.reject': 'Tester\'s report sent back', 'testlab.round.assign': 'Test round given out', 'testlab.round.create': 'Test round made', 'testlab.round.unassign': 'Test round taken back', 'testlab.round.update': 'Test round changed', 'testlab.tester.add': 'Tester added', 'testlab.tester.self-update': 'Tester changed their details', 'testlab.tester.update': 'Tester changed',
  // Who looked (#1035)
  'activity.exported': 'Activity downloaded', 'booking.contact_opened': 'Guest\'s details opened', 'guest.list_read': 'List of guests read', 'guest.looked_up': 'Guest looked up', 'guest.exported': 'Guest\'s data given to them', 'guest.forgotten': 'Guest forgotten',
  'file.opened': 'File opened', 'statement.exported': 'Statement downloaded', 'invoice.exported': 'Invoice downloaded', 'report.exported': 'Report downloaded',
  'activity.cleared': 'Old activity removed, its time was up', 'activity.digest_mismatch': 'A day of activity isn\'t what was written',
  'prospect.added': 'Prospect added', 'prospect.changed': 'Prospect changed', 'prospect.visited': 'Prospect visited', 'prospect.pack_changed': 'Prospect\'s pack changed', 'prospect.pack_sent': 'Prospect\'s pack sent', 'prospect.pack_taken_back': 'Prospect\'s pack taken back', 'prospect.photo_added': 'Prospect\'s photo added', 'prospect.photo_removed': 'Prospect\'s photo taken off', 'prospect.cleared': 'Prospect cleared', 'field_area.opened': 'Area opened for scouts', 'field_area.reopened': 'Area opened again', 'field_area.changed': 'Area changed', 'field_area.closed': 'Area closed to scouts', 'field_area.scouts_set': 'Scouts put on an area',
  'prospect.contact_opened': 'Prospect\'s contact opened',
  'field_report.sent': 'Problem reported from the field', 'field_report.photo_added': 'Photo added to a field report', 'field_report.late': 'Field report past its time', 'field_report.answered': 'Field report taken', 'field_report.closed': 'Field report closed', 'field_report.issue_opened': 'GitHub issue opened from a field report', 'field_report.tidied': 'Old field reports\' words and places deleted', 'field_report.sorted': 'Week\'s field reports sorted', 'field_report.sorting_read': 'Sorted field reports read',
  'check_in.started': 'Scout checked in', 'check_in.missed': 'Scout hadn\'t checked out', 'check_in.ended': 'Scout is back',
  'prospect.call_tried': 'Prospect rung, nobody answered', 'prospect.call_passed': 'Prospect\'s pack checked by phone', 'prospect.test_booked': 'Test in person booked', 'prospect.test_passed': 'Test in person passed', 'prospect.sent_back': 'Prospect\'s pack sent back to the scout', 'prospect.fee_earned': 'Scout\'s fee earned', 'agreement.read': 'Partner\'s signed agreement read', 'agreement.opened': 'Agreement opened for a partner to sign', 'agreement.code_sent': 'Code to sign an agreement', 'agreement.code_wrong': 'Wrong code for an agreement', 'agreement.refused': 'Agreement not signed: one of our numbers', 'agreement.signed': 'Partner signed its agreement', 'agreement.countersigned': 'Agreement signed by both', 'agreement.copy_sent': 'Partner\'s copy of its agreement', 'agreement.ended': 'Agreement ended unsigned', 'agreement.scout_number': 'Scout\'s own number changed', 'scout_pay.worked_out': 'Scouts\' pay worked out', 'scout_pay.taken_back': 'Scout\'s fee taken back', 'scout_pay.take_back_undone': 'Scout\'s fee no longer taken back', 'scout_pay.account_set': 'Scout\'s payout account set', 'prospect.listed': 'Prospect\'s product in Catalogue', 'prospect.listing_drafted': 'Listing drafted from the partner\'s words', 'prospect.paper_read': 'Prospect\'s paper read by the AI', 'prospect.paper_confirmed': 'Prospect\'s paper and its last day confirmed', 'prospect.paper_recorded': 'Prospect\'s paper recorded as a partner check', 'prospect.photos_listed': 'Pack\'s photos put on its draft product',
  'tip.received': 'Tip received', 'tip.answered': 'Tip answered', 'tip.business_told': 'Business told how we heard of it', 'tip.contact_opened': 'Tip\'s contact opened', 'tip.earned': 'Tip earned a reward', 'tip.reward_given': 'Tip\'s reward given as trip credit', 'tip.reward_listed': 'Tip\'s reward set down for the payout list', 'tip.reward_unlisted': 'Tip\'s reward taken off the payout list', 'tip.payee_set': 'How a spotter is paid changed', 'tip.spotter_forgotten': 'Spotter\'s number forgotten', 'atlas.removed': 'Atlas entry removed',
  'guide.words_saved': 'Words for the guide saved', 'guide.published': 'Place put on the guide', 'guide.taken_off': 'Place taken off the guide',
  'atlas.added': 'Atlas entry added', 'atlas.changed': 'Atlas entry changed', 'atlas.merged': 'Atlas entries merged', 'atlas.separated': 'Atlas entries kept apart', 'atlas.contact_opened': 'Atlas contact opened', 'atlas.exported': 'Atlas downloaded', 'atlas.category_added': 'Atlas kind added', 'atlas.category_changed': 'Atlas kind renamed', 'atlas.category_retired': 'Atlas kind retired', 'atlas.category_back': 'Atlas kind brought back',
  'atlas.page_pasted': 'Page pasted for atlas leads', 'atlas.page_dropped': 'Page for atlas leads taken off', 'atlas.page_read': 'Supply desk read a page for atlas leads', 'atlas.leads_proposed': 'Atlas leads proposed', 'atlas.lead_accepted': 'Atlas lead accepted', 'atlas.lead_declined': 'Atlas lead turned down', 'atlas.lead_back': 'Atlas lead put back', 'atlas.leads_report': 'Atlas leads report kept',
  'starter.import_started': 'Starter places asked for', 'starter.imported': 'Starter places brought in', 'starter.gone': 'Starter place taken off by a scout', 'starter.dropped': 'Starter places dropped', 'starter.finished': 'Starter places finished with',
  'place.proved': 'Place proved by a scout', 'place.checked': 'Place checked again by a scout', 'place.changed': 'Place of ours changed', 'place.taken_off': 'Place of ours taken off', 'place.put_back': 'Place of ours put back',
  'gate.pinned': 'Gate pinned', 'gate.changed': 'Gate changed', 'gate.own_off': 'Product follows its partner\'s gate again', 'gate.asked': 'Partner asked to pin their gate', 'gate.given': 'Guest\'s own gate opened for their driver', 'gate.removed': 'Guest\'s own gate taken off', 'gate.guests_cleared': 'Guests\' own gates deleted after their trips', 'gate_ask': 'Link to pin a gate sent',
  'pipeline.lead_added': 'Lead added', 'pipeline.lead_changed': 'Lead changed', 'pipeline.stage_changed': 'Lead moved to another stage', 'pipeline.lead_won': 'Lead won: it is a Company now', 'pipeline.leads_imported': 'Leads imported', 'pipeline.quote_linked': 'Quote linked to a lead', 'pipeline.quote_changed': 'When a lead asked for a quote corrected', 'pipeline.quote_unlinked': 'Quote taken off a lead',
  'pipeline.card_read': 'Sales desk read a lead\'s pages', 'pipeline.draft_written': 'Sales desk drafted a message', 'pipeline.draft_ready': 'Sales message approved, ready to copy', 'pipeline.draft_sent': 'Sales message marked as sent', 'pipeline.batch_proposed': 'Sales desk proposed who to write to next',
  'tripdays.chased': 'Partner chased', 'tripdays.host_told': 'Host told a ride has no car', 'tripdays.asked_by_hand': 'Partner asked again by hand', 'tripdays.driver_saved': 'Driver\'s details entered', 'tripdays.driver_told': 'Guest given their driver', 'tripdays.driver_in_morning': 'Driver named in the morning message', 'tripdays.drivers_cleared': 'Old drivers\' details removed', 'tripdays.contact_opened': 'Guest\'s number opened on the trip-day board',
  'tripdays.called': 'Someone on duty called', 'tripdays.call_taken': 'Taken by someone on duty', 'tripdays.call_over': 'A call to duty ended by itself', 'tripdays.call_unanswered': 'Nobody on duty answered', 'tripdays.roster_changed': 'Duty roster changed', 'tripdays.duty_day_changed': 'A day\'s duty changed',
  'incident.opened': 'Something went wrong on a trip', 'incident.told': 'When we were told was put right', 'incident.answered': 'Taken by someone on duty', 'incident.step_done': 'Runbook step done', 'incident.step_undone': 'Runbook step not done after all', 'incident.message': 'Guest told about it', 'incident.refund_asked': 'Refund beyond the terms asked for', 'incident.note': 'Note added', 'incident.closed': 'Closed', 'incident.reopened': 'Opened again', 'incident.runbook_changed': 'Runbook changed', 'incident.words_cleared': 'Words about forgotten guests removed', 'trip_news': 'News about the trip sent to the guest',
  'partner_chase': 'Partner asked again by message', 'driver_ask': 'Asked who is driving', 'driver_details': 'Guest sent their driver', 'duty_page': 'Message to someone on duty',
  'memory.photo_opened': 'Guest\'s allowed photo opened', 'memory.public_stopped': 'Someone on the trip stopped a photo\'s public use', 'memory.public_allowed': 'A guest said a photo may be used publicly', 'memory.public_taken_back': 'A guest took back that a photo may be used', 'content.written': 'Growth desk wrote words for a picture', 'content.ready': 'Picture and words approved, ready to publish by hand', 'content.downloaded': 'Approved picture downloaded', 'content.used': 'Picture marked as published', 'content.taken_out': 'Taken out of the content queue',
  'note': 'Note'
}

/** The same, said to the partner it is about */
const TO_PARTNER: Record<string, string> = {
  'partner.ask_told': 'The host asked for a stop', 'booking.line_accepted': 'Said yes', 'booking.line_declined': 'Said no', 'booking.line_timed_out': 'Not answered in time',
  'partner.booking_off': 'A booking you were on was cancelled', 'partner.booking_moved': 'A booking you are on moved to another day', 'listing.withdrawn': 'Taken back from the host',
  'partner.in_stay_told': 'A guest in a flat ordered from you', 'partner.in_stay_moved': 'An order moved', 'partner.in_stay_off': 'An order is off',
  'partner.move_told': 'Told a guest asked to move (weather)', 'payout.marked_paid': 'Payout sent to you', 'listing.partner_told': 'Told the answer about your experience'
}

/**
 * An action in words. `booking.<status>`, which the booking server writes on
 * a change of status, reads "Now: …"; one with no words of its own reads as
 * its last part, so a new action is never an empty line.
 */
export function activityWords(action: string, statusWords: Record<string, { label: string }> = {}, as: 'host' | 'partner' = 'host'): string {
  const known = (as === 'partner' ? TO_PARTNER[action] : undefined) ?? ACTION[action]
  if (known) return known
  const status = action.startsWith('booking.') ? statusWords[action.slice(8)] : undefined
  if (status) return `Now: ${status.label}`
  const last = (action.split('.').pop() ?? action).replace(/[_-]+/g, ' ').trim()
  return last.charAt(0).toUpperCase() + last.slice(1)
}

/** Detail keys in words; flags and internal fields left out */
const DETAIL_KEY: Record<string, string | null> = { invoice: 'invoice', company: 'company', about: 'about', kind: 'what', channel: 'by', result: 'result', outcome: null, totalFromPesewas: 'total was', totalToPesewas: 'total now', daysBefore: 'days before', termsApply: null, why: 'why', reason: 'why', product: 'stop', validUntil: 'pay by', paystackRefundId: null, via: 'made by', code: null, line: null, item: null, change: 'what', order: null, group: null, verified: 'Paystack took', verifiedPesewas: 'Paystack took', notice: 'its notice said', noticePesewas: 'its notice said', partnersPesewas: 'to partners', priceOffPesewas: 'refund off the price', amountPesewas: null, keptAs: 'kept as', reward: 'the organiser\'s place', belowOwedPesewas: 'under what is owed by', itemsBefore: 'items then' }
const WHY: Record<string, string> = { guest: 'the guest asked', full_refund: 'full refund', timeout: 'no answer in time', partner_declined: 'partner said no', admin: 'by staff', late_payment: 'paid too late', overpaid: 'paid twice', hold_ran_out: 'not paid while we held it', quote_ran_out: 'the quote ran out unpaid', shares_unpaid: 'the group\'s shares weren\'t all in by the deadline', all_said_yes: 'every partner said yes', nothing_to_charge: 'cancelled, nothing to charge' }

/** An event's details in a line: amounts in cedis, statuses in staff's words. The amount itself stands on its own (`timelineAmount()`) */
export function timelineDetails(d: Record<string, unknown> | null, words: { cedis: (pesewas: number) => string, status: Record<string, { label: string }> }): string {
  if (!d) return ''
  const value = (k: string, v: unknown) => /Pesewas$/.test(k) || ((k === 'verified' || k === 'notice') && typeof v === 'number')
    ? words.cedis(Number(v))
    : ['why', 'reason'].includes(k) && typeof v === 'string'
      ? (WHY[v] ?? v.replace(/_/g, ' '))
      : ['status', 'from', 'to'].includes(k) && typeof v === 'string' && v in words.status ? words.status[v]!.label : /^[a-z_]+$/.test(String(v)) ? String(v).replace(/_/g, ' ') : String(v)
  return Object.entries(d)
    // Ids mean nothing to a reader: what they name is said by name, where it may be
    .filter(([k, v]) => k !== 'person' && !isActivityId(v))
    .filter(([k, v]) => v != null && typeof v !== 'object' && typeof v !== 'boolean' && DETAIL_KEY[k] !== null)
    .map(([k, v]) => `${DETAIL_KEY[k] ?? k.replace(/Pesewas$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()}: ${value(k, v)}`)
    .join(' · ')
}

/** Fields that changed, in words: weekend rate: GH₵950 → GH₵1,050. One whose value isn't kept says only that it changed */
export function changedFieldWords(change: TimelineEntry['change'], cedis: (pesewas: number) => string): string {
  const value = (field: string, v: unknown) => v == null ? 'none' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'number' && /Pesewas$/.test(field) ? cedis(v) : String(v).replace(/_/g, ' ')
  return (change ?? []).map((c) => {
    const name = c.field.replace(/Pesewas$/, '').replace(/[._]/g, ' ').replace(/([A-Z])/g, ' $1').toLowerCase()
    return c.kept === false || isActivityId(c.before) || isActivityId(c.after) ? `${name} changed` : `${name}: ${value(c.field, c.before)} → ${value(c.field, c.after)}`
  }).join(' · ')
}

export const timelineAmount = (d: Record<string, unknown> | null): number | null => typeof d?.amountPesewas === 'number' ? d.amountPesewas : null

/** A message's own row in WhatsApp's ledger, or a partner's own line of a booking (#1034), and the line that already says it to the host */
const SAID_BY: Record<string, string> = { 'partner.booking_off': 'booking.cancelled', 'partner.booking_moved': 'booking.date_changed', partner_ask: 'partner.ask_told', in_stay_partner: 'partner.in_stay_told', in_stay_moved: 'partner.in_stay_moved', in_stay_off: 'partner.in_stay_off', partner_move: 'partner.move_told', partner_change: 'partner.change_told', booking_details: 'booking.message_sent', quote_ready: 'booking.message_sent' }
const SAME_TIME_MS = 2 * 60_000

/** One telling, one line: a message's own row goes when the line about it is there */
export function withoutTwice<T extends { at: string, action: string, bookingCode?: string | null }>(entries: T[]): T[] {
  return entries.filter(e => !SAID_BY[e.action] || !entries.some(o => o.action === SAID_BY[e.action] && o.bookingCode === e.bookingCode && Math.abs(Date.parse(o.at) - Date.parse(e.at)) <= SAME_TIME_MS))
}

/** Newest first, under the day they happened by Ghana's clock (GMT all year) */
export function activityByDay<T extends { at: string }>(entries: T[]): Array<{ day: string, entries: T[] }> {
  const days: Array<{ day: string, entries: T[] }> = []
  for (const e of [...entries].reverse()) {
    const day = e.at.slice(0, 10)
    if (days.at(-1)?.day !== day) days.push({ day, entries: [] })
    days.at(-1)!.entries.push(e)
  }
  return days
}

/**
 * Who, as the host's people read it (D402): their own colleagues by name, a
 * partner's people as the partner, 82Brands' staff as 82Brands unless they
 * are in the host's team too, and the guest, never by name.
 */
export function activityWho(a: { kind: ActivityActorKind, name: string | null, ours: boolean, role: string | null, partner: string | null, platform: string | null }): string | null {
  if (a.kind === 'partner') return a.partner ?? 'the partner'
  // Their account can be gone; what they did isn't
  if (a.kind === 'user') return !a.ours && a.role === 'sys-admin' ? a.platform : a.name ?? 'someone no longer here'
  if (a.kind === 'guest') return 'the guest'
  if (a.kind === 'agent') return 'an AI assistant'
  return null
}
