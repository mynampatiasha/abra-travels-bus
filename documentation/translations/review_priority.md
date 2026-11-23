# Translations to review first

AI draft translations, pending native-speaker review. These messages touch money, refunds, cancellation, payment, safety/SOS, legal text or permissions: a wrong word here can cost a customer money, mislead someone in an emergency or misstate a rule. Native reviewers check every one of them, in every language, before anything else (documentation/multilingual.md says how to mark a language reviewed).

Selection: by key prefix and by English wording (script in handoff/ai-translations/REPORT.md). The driver_app rows now live in `apps/driver_app/l10n/driver_<lang>.arb` like the other apps.

526 messages: 71 SOS / safety, 40 refund, 37 cancellation, 167 payment / fare / fee / GST, 128 commission / payout / settlement / bank, 7 legal / terms / privacy, 70 permission / access / account security, 6 booking rules (money impact).

| app | key | why | English |
|---|---|---|---|
| customer_app | amenityEmergencyExit | SOS / safety | Emergency exit |
| customer_app | routeWomenSafetyTitle | SOS / safety | Women Safety |
| customer_app | onboardingSafetyTitle | SOS / safety | Safety and support |
| customer_app | onboardingSafetyBody | SOS / safety | Safety tools for women, SOS, and help from our team when you need it. |
| customer_app | supportHelpMessage | SOS / safety | Answers about bookings, cancellations, payments, travel and safety will be collected here soon. |
| customer_app | infoAboutBody | SOS / safety | Bus booking, live journeys and travel safety, in one app. |
| customer_app | cancelReasonMedical | SOS / safety | Medical emergency |
| customer_app | trackSos | SOS / safety | SOS |
| customer_app | sosTitle | SOS / safety | Women safety |
| customer_app | sosSubtitle | SOS / safety | Press and hold in an emergency |
| customer_app | sosIntro | SOS / safety | Hold the button for 3 seconds to alert your contacts, share your live location and notify the safety team. |
| customer_app | sosButton | SOS / safety | SOS |
| customer_app | sosButtonSemantics | SOS / safety | SOS. Press and hold for 3 seconds. |
| customer_app | sosSeconds | SOS / safety | {seconds}s |
| customer_app | sosReleasedEarly | SOS / safety | Released too early. Hold for 3 seconds |
| customer_app | sosNote | SOS / safety | Releasing early cancels. Nothing is sent until the ring is full. |
| customer_app | sosContacts | SOS / safety | Emergency contacts |
| customer_app | sosContactsEmpty | SOS / safety | No emergency contacts yet. Add one so they can be alerted. |
| customer_app | sosCall | SOS / safety | Call {name} |
| customer_app | sosAddContact | SOS / safety | Add contact |
| customer_app | sosShareLocation | SOS / safety | Share live location |
| customer_app | sosHelplines | SOS / safety | Helplines |
| customer_app | helplineWomen | SOS / safety | Women helpline |
| customer_app | helplinePolice | SOS / safety | Police |
| customer_app | helplineAmbulance | SOS / safety | Ambulance |
| customer_app | helplineAbra | SOS / safety | Abra safety desk |
| customer_app | contactAddTitle | SOS / safety | Add emergency contact |
| customer_app | contactNameLabel | SOS / safety | Name |
| customer_app | contactPhoneLabel | SOS / safety | Mobile number |
| customer_app | contactRelationLabel | SOS / safety | Relationship |
| customer_app | contactSave | SOS / safety | Save contact |
| customer_app | contactNameRequired | SOS / safety | Enter a name |
| customer_app | contactPhoneRequired | SOS / safety | Enter a 10-digit mobile number |
| customer_app | sosAlertTitle | SOS / safety | Help is on the way |
| customer_app | sosAlertSubtitle | SOS / safety | Alert sent {time} |
| customer_app | sosAlertMessage | SOS / safety | Stay where you are if it’s safe. Your live location is being shared. |
| customer_app | sosAlertContacts | SOS / safety | {count, plural, one{# emergency contact notified} other{# emergency contacts notified}} |
| customer_app | sosAlertLocation | SOS / safety | Live location shared every 10 seconds |
| customer_app | sosAlertPolice | SOS / safety | Police control room informed (112) |
| customer_app | sosAlertTeam | SOS / safety | Abra safety team will call you in about 1 minute |
| customer_app | sosCall112 | SOS / safety | Call 112 now |
| customer_app | sosImSafe | SOS / safety | I’m safe, cancel alert |
| customer_app | sosSafeConfirmTitle | SOS / safety | Cancel the alert? |
| customer_app | sosSafeConfirmBody | SOS / safety | Your contacts and the safety team will be told that you are safe. |
| customer_app | sosSafeConfirmYes | SOS / safety | Yes, I’m safe |
| customer_app | sosSafeConfirmNo | SOS / safety | Keep the alert |
| customer_app | sosFailed | SOS / safety | The alert could not be sent. Call 112 now. |
| customer_app | shareOnBanner | SOS / safety | {count, plural, one{Sharing live with # person} other{Sharing live with # people}} until the trip ends ({time}) |
| customer_app | shareOnBannerNobody | SOS / safety | Sharing live until the trip ends ({time}) |
| customer_app | shareOffBanner | SOS / safety | Sharing is off. Nobody can see your location. |
| customer_app | shareLinkTitle | SOS / safety | Share link |
| customer_app | shareLinkCopied | SOS / safety | Link copied |
| customer_app | shareMessage | SOS / safety | Follow my bus journey live: {url} |
| customer_app | sharePeople | SOS / safety | People with access |
| customer_app | sharePersonViewed | SOS / safety | Viewed {minutes} min ago |
| customer_app | sharePersonNotOpened | SOS / safety | Not opened yet |
| customer_app | sharePeopleNone | SOS / safety | No one yet. Start sharing to create a link. |
| customer_app | shareStop | SOS / safety | Stop sharing |
| customer_app | shareStart | SOS / safety | Start sharing |
| customer_app | shareStopped | SOS / safety | Sharing stopped |
| customer_app | shareStarted | SOS / safety | Sharing started |
| customer_app | notifFilterSafety | SOS / safety | Safety |
| customer_app | notifEmptyMessage | SOS / safety | Booking updates, offers and safety alerts will appear here. |
| admin_app | msgKindSosAlert | SOS / safety | SOS alert |
| driver_app | police_check | SOS / safety | Police Check |
| driver_app | sos_title | SOS / safety | Emergency SOS |
| driver_app | send_sos | SOS / safety | Send SOS |
| driver_app | sos_accident | SOS / safety | Accident |
| driver_app | sos_breakdown | SOS / safety | Breakdown |
| driver_app | sos_medical | SOS / safety | Medical Emergency |
| driver_app | sos_threat | SOS / safety | Threat or Fight |
| customer_app | cancelPolicyRefund | refund | {percent}% refund |
| customer_app | cancelPolicyNoRefund | refund | No refund |
| customer_app | payFailedRefundNote | refund | If money was debited, it is refunded in 5–7 working days. Ref {reference}. |
| customer_app | payFailedRefundNoteShort | refund | If money was debited, it is refunded in 5–7 working days. |
| customer_app | statusRefundProcessing | refund | Refund processing |
| customer_app | statusRefunded | refund | Refunded |
| customer_app | tripsEmptyCancelledMessage | refund | Trips you cancel will show up here with their refund status. |
| customer_app | tdRefundLink | refund | Refund for seats {seats} |
| customer_app | cancelEstimate | refund | Refund estimate |
| customer_app | cancelTierBefore | refund | More than {hours} hours before departure: {percent}% refund |
| customer_app | cancelTierBetween | refund | {from} to {to} hours before departure: {percent}% refund |
| customer_app | cancelTierUnder | refund | Under {hours} hours before departure: {percent}% refund |
| customer_app | cancelRefundAmount | refund | Refund amount |
| customer_app | cancelRefundNote | refund | Refunded to your original payment method in 5 to 7 working days. The convenience fee is not refundable. |
| customer_app | cancelPickSeat | refund | Select at least one seat to see your refund. |
| customer_app | cancelBarRefund | refund | Refund |
| customer_app | cancelSheetRefund | refund | You will get {amount} back in 5 to 7 working days. |
| customer_app | cancelSheetNoRefund | refund | No refund applies at this time. |
| customer_app | refundTitle | refund | Refund status |
| customer_app | refundAmountLabel | refund | Refund amount |
| customer_app | refundDoneLabel | refund | Refunded |
| customer_app | refundTo | refund | To {method} |
| customer_app | refundRequested | refund | Refund requested |
| customer_app | refundRequestedLine | refund | {date} • {time} • {count, plural, one{# seat cancelled} other{# seats cancelled}} |
| customer_app | refundProcessing | refund | Processing |
| customer_app | refundProcessingLine | refund | Sent to your bank. Expected by {date} |
| customer_app | refundProcessingDone | refund | Bank confirmed on {date} |
| customer_app | refundRefunded | refund | Refunded |
| customer_app | refundRefundedExpected | refund | Expected by {date} |
| customer_app | refundRefundedLine | refund | Credited on {date} • {time} |
| customer_app | refundUtr | refund | UTR number |
| customer_app | refundUtrPending | refund | Available once refunded |
| customer_app | refundUtrCopy | refund | Copy UTR |
| customer_app | refundUtrCopied | refund | UTR copied |
| customer_app | refundHelp | refund | Refund taking longer? Get help |
| customer_app | refundFailedRetrying | refund | The refund failed at the bank. Our team is retrying it. |
| customer_app | refundRejected | refund | This refund was not approved: {reason} |
| customer_app | refundBack | refund | Back to My Trips |
| admin_app | msgPageSubtitle | refund | Every WhatsApp message and email Abra sends to customers: booking, payment, cancellation, refund and delay. |
| admin_app | msgKindRefundPaid | refund | Refund paid |
| shared | commonCancel | cancellation | Cancel |
| customer_app | tripUnavailableMessage | cancellation | It may have departed or been cancelled. Search again to see current buses. |
| customer_app | routeCancelBookingTitle | cancellation | Cancel booking |
| customer_app | myTripsGuestMessage | cancellation | Your upcoming and past journeys, tickets and cancellations appear here once you log in. |
| customer_app | cancelPolicyTitle | cancellation | Cancellation policy |
| customer_app | cancelPolicyBefore | cancellation | Before {hours} hours |
| customer_app | cancelPolicyBetween | cancellation | {from} to {to} hours |
| customer_app | cancelPolicyUnder | cancellation | Under {hours} hours |
| customer_app | termsAgree | cancellation | I agree to the Terms and the cancellation policy |
| customer_app | tripsTabCancelled | cancellation | Cancelled ({count}) |
| customer_app | statusCancelled | cancellation | Cancelled |
| customer_app | tripsEmptyCancelledTitle | cancellation | No cancelled trips |
| customer_app | tdCancelSeats | cancellation | Cancel seats |
| customer_app | cancelTitle | cancellation | Cancel booking |
| customer_app | cancelSelectSeats | cancellation | Select seats to cancel |
| customer_app | cancelFarePaid | cancellation | Fare paid ({count, plural, one{# seat} other{# seats}}) |
| customer_app | cancelCharge | cancellation | Cancellation charge ({percent}%) |
| customer_app | cancelReasonTitle | cancellation | Reason for cancelling |
| customer_app | cancelReasonPlans | cancellation | Change of plans |
| customer_app | cancelReasonMistake | cancellation | Booked by mistake |
| customer_app | cancelReasonBetter | cancellation | Found a better option |
| customer_app | cancelReasonOther | cancellation | Other |
| customer_app | cancelAction | cancellation | {count, plural, one{Cancel # seat} other{Cancel # seats}} |
| customer_app | cancelSheetTitle | cancellation | {count, plural, one{Cancel # seat?} other{Cancel # seats?}} |
| customer_app | cancelSheetBody | cancellation | Seats {seats} on {route} will be released. This can’t be undone. |
| customer_app | cancelKeep | cancellation | Keep booking |
| customer_app | cancelConfirm | cancellation | Yes, cancel seats |
| customer_app | cancelFailed | cancellation | The seats could not be cancelled. Please try again. |
| admin_app | tripCancelled | cancellation | Cancelled |
| admin_app | tripCancel | cancellation | Cancel trip |
| admin_app | tripCancelTitle | cancellation | Cancel this trip? |
| admin_app | tripCancelMessage | cancellation | It is removed from customer search immediately. This cannot be undone. |
| admin_app | tripCancelledNotice | cancellation | Trip cancelled. |
| admin_app | kycCancel | cancellation | Cancel |
| admin_app | commCancel | cancellation | Cancel |
| admin_app | msgKindBookingCancelled | cancellation | Booking cancelled |
| admin_app | msgKindTripCancelled | cancellation | Trip cancelled |
| customer_app | sortFareLowest | payment / fare / fee / GST | Price: lowest first |
| customer_app | sortFareHighest | payment / fare / fee / GST | Price: highest first |
| customer_app | tripFareFrom | payment / fare / fee / GST | From {fare} |
| customer_app | tripCardSemantics | payment / fare / fee / GST | {operator}, {busType}. Departs {departure}, arrives {arrival}. {fare}. {seats}. |
| customer_app | filterMaxFare | payment / fare / fee / GST | Maximum price |
| customer_app | filterMaxFareValue | payment / fare / fee / GST | Up to {fare} |
| customer_app | tripDetailsFareNote | payment / fare / fee / GST | Lowest seat price. The amount to pay is shown before payment. |
| customer_app | routePaymentTitle | payment / fare / fee / GST | Payment |
| customer_app | routeSettingsTitle | payment / fare / fee / GST | Settings |
| customer_app | homeSubtitle | payment / fare / fee / GST | Find buses between cities and compare timings and fares. |
| customer_app | homeTrustFares | payment / fare / fee / GST | Fares are shown before you choose |
| customer_app | homeOfferCopied | payment / fare / fee / GST | Code {code} copied. Paste it at the payment step. |
| customer_app | onboardingStep | payment / fare / fee / GST | Step {current} of {total} |
| customer_app | onboardingSearchBody | payment / fare / fee / GST | Pick your cities and a date to compare timings, fares and bus types. No account needed. |
| customer_app | onboardingBookBody | payment / fare / fee / GST | Pick a seat, add passengers and pay securely. Booking opens in the app soon. |
| customer_app | routeNotificationSettingsTitle | payment / fare / fee / GST | Notification settings |
| customer_app | seatSemantics | payment / fare / fee / GST | Seat {seat}, {status}, {price} |
| customer_app | seatSemanticsNoPrice | payment / fare / fee / GST | Seat {seat}, {status} |
| customer_app | seatTotal | payment / fare / fee / GST | Total |
| customer_app | holdChipSemantics | payment / fare / fee / GST | Seats held for {time} |
| customer_app | holdBanner | payment / fare / fee / GST | Seats held for {time}. Pay before the timer ends. |
| customer_app | holdExpiredBarTitle | payment / fare / fee / GST | Seat hold expired |
| customer_app | holdExpiredTitle | payment / fare / fee / GST | Your seats were released |
| customer_app | holdExpiredMessageGeneric | payment / fare / fee / GST | The 10-minute hold ended before payment was completed. No money was taken. The seats may still be available. |
| customer_app | holdExpiredMessage | payment / fare / fee / GST | The 10-minute hold ended before payment was completed. No money was taken. Seats {seats} may still be available. |
| customer_app | holdExpiredAgain | payment / fare / fee / GST | Choose seats again |
| customer_app | holdExpiredBack | payment / fare / fee / GST | Back to search results |
| customer_app | gstTitle | payment / fare / fee / GST | GST / ID details |
| customer_app | gstHint | payment / fare / fee / GST | Optional, for business travel |
| customer_app | gstGstin | payment / fare / fee / GST | GSTIN |
| customer_app | gstCompany | payment / fare / fee / GST | Company name |
| customer_app | gstGstinError | payment / fare / fee / GST | Enter a valid GSTIN, e.g. 29ABCDE1234F1Z5 |
| customer_app | gstCompanyError | payment / fare / fee / GST | Enter the company name |
| customer_app | reviewSubtitle | payment / fare / fee / GST | Check details before paying |
| customer_app | reviewProceed | payment / fare / fee / GST | Proceed to pay |
| customer_app | couponTitle | payment / fare / fee / GST | Coupon |
| customer_app | couponCodeLabel | payment / fare / fee / GST | Coupon code |
| customer_app | couponApply | payment / fare / fee / GST | Apply |
| customer_app | couponApplied | payment / fare / fee / GST | {code} applied. You save {amount} |
| customer_app | couponRemove | payment / fare / fee / GST | Remove |
| customer_app | couponInvalid | payment / fare / fee / GST | This coupon is not valid for this route |
| customer_app | fareTitle | payment / fare / fee / GST | Fare breakup |
| customer_app | fareSummaryTitle | payment / fare / fee / GST | Fare summary |
| customer_app | fareBase | payment / fare / fee / GST | Base fare ({count, plural, one{# seat} other{# seats}}) |
| customer_app | fareGst | payment / fare / fee / GST | GST ({percent}%) |
| customer_app | fareConvenienceFee | payment / fare / fee / GST | Convenience fee |
| customer_app | fareDiscount | payment / fare / fee / GST | Discount |
| customer_app | payTitle | payment / fare / fee / GST | Payment |
| customer_app | paySubtitle | payment / fare / fee / GST | Total {amount} |
| customer_app | payMethodUpi | payment / fare / fee / GST | UPI |
| customer_app | payMethodUpiHint | payment / fare / fee / GST | Pay with any UPI app |
| customer_app | payMethodCard | payment / fare / fee / GST | Credit / Debit card |
| customer_app | payMethodCardHint | payment / fare / fee / GST | Visa, Mastercard, RuPay |
| customer_app | payMethodNetBanking | payment / fare / fee / GST | Net banking |
| customer_app | payMethodNetBankingHint | payment / fare / fee / GST | All major banks |
| customer_app | payMethodWallet | payment / fare / fee / GST | Wallets |
| customer_app | payMethodWalletHint | payment / fare / fee / GST | Paytm, PhonePe, Amazon Pay |
| customer_app | payUpiGpay | payment / fare / fee / GST | GPay |
| customer_app | payUpiPhonepe | payment / fare / fee / GST | PhonePe |
| customer_app | payUpiPaytm | payment / fare / fee / GST | Paytm |
| customer_app | payUpiBhim | payment / fare / fee / GST | BHIM |
| customer_app | payUpiId | payment / fare / fee / GST | Or enter UPI ID |
| customer_app | payUpiIdHint | payment / fare / fee / GST | name@bank |
| customer_app | payUpiIdError | payment / fare / fee / GST | Enter a valid UPI ID, e.g. name@bank |
| customer_app | payUpiVerify | payment / fare / fee / GST | Verify |
| customer_app | payUpiVerified | payment / fare / fee / GST | UPI ID looks good |
| customer_app | payCardNumber | payment / fare / fee / GST | Card number |
| customer_app | payCardNumberError | payment / fare / fee / GST | Enter a valid card number |
| customer_app | payCardExpiry | payment / fare / fee / GST | Expiry |
| customer_app | payCardExpiryError | payment / fare / fee / GST | Enter a valid expiry |
| customer_app | payCardCvv | payment / fare / fee / GST | CVV |
| customer_app | payCardCvvError | payment / fare / fee / GST | Enter 3 digits |
| customer_app | payCardName | payment / fare / fee / GST | Name on card |
| customer_app | payCardNameError | payment / fare / fee / GST | Enter the name on the card |
| customer_app | payBankSbi | payment / fare / fee / GST | SBI |
| customer_app | payBankHdfc | payment / fare / fee / GST | HDFC |
| customer_app | payBankIcici | payment / fare / fee / GST | ICICI |
| customer_app | payBankAxis | payment / fare / fee / GST | Axis |
| customer_app | payBankKotak | payment / fare / fee / GST | Kotak |
| customer_app | payWalletPaytm | payment / fare / fee / GST | Paytm Wallet |
| customer_app | payWalletPhonepe | payment / fare / fee / GST | PhonePe Wallet |
| customer_app | payWalletAmazon | payment / fare / fee / GST | Amazon Pay |
| customer_app | payEncrypted | payment / fare / fee / GST | Payments are encrypted and processed by a PCI-DSS partner |
| customer_app | payHoldCaption | payment / fare / fee / GST | Hold {time} |
| customer_app | payAction | payment / fare / fee / GST | Pay {amount} |
| customer_app | payShareAction | payment / fare / fee / GST | Ask someone else to pay |
| customer_app | payChooseNext | payment / fare / fee / GST | On the next screen you choose how to pay: a UPI app, a QR code, a card or net banking. Your card details are never typed into this app. |
| customer_app | payShareMessage | payment / fare / fee / GST | Please pay {amount} for my bus ticket with this link: {link} |
| customer_app | payShareFailed | payment / fare / fee / GST | The link could not be made. Please try again. |
| customer_app | payProcessingBarTitle | payment / fare / fee / GST | Processing payment |
| customer_app | payProcessingBarSubtitle | payment / fare / fee / GST | Please wait |
| customer_app | payProcessingTitle | payment / fare / fee / GST | Processing your payment |
| customer_app | payProcessingMessage | payment / fare / fee / GST | Don’t close this screen or press back. This usually takes under 10 seconds. |
| customer_app | payFailedBarTitle | payment / fare / fee / GST | Payment failed |
| customer_app | payFailedBarSubtitle | payment / fare / fee / GST | No booking was made |
| customer_app | payFailedTitle | payment / fare / fee / GST | Payment failed |
| customer_app | payFailedMessage | payment / fare / fee / GST | Your bank declined the transaction (code {code}). Try another method or retry. |
| customer_app | payFailedNetwork | payment / fare / fee / GST | We could not reach the payment service. Check your connection and try again. |
| customer_app | payRetry | payment / fare / fee / GST | Retry payment |
| customer_app | payChangeMethod | payment / fare / fee / GST | Change payment method |
| customer_app | payBackToReview | payment / fare / fee / GST | Back to review |
| customer_app | holdBannerShort | payment / fare / fee / GST | Seats held for {time} |
| customer_app | ticketPaid | payment / fare / fee / GST | Paid {amount} |
| customer_app | tdBookedLine | payment / fare / fee / GST | {date} • {time} • Paid {amount} |
| admin_app | mfaRecoverySubtitle | payment / fare / fee / GST | Enter one of your recovery codes. Each code works once. |
| admin_app | mfaRecoveryCode | payment / fare / fee / GST | Recovery code |
| admin_app | fieldFare | payment / fare / fee / GST | Lowest fare (rupees) |
| admin_app | tripFareValue | payment / fare / fee / GST | from {fare} |
| admin_app | settingsTabWhatsApp | payment / fare / fee / GST | WhatsApp |
| admin_app | settingsTabEmail | payment / fare / fee / GST | Email |
| admin_app | settingsTestConnection | payment / fare / fee / GST | Test connection |
| admin_app | settingsTestEmailTo | payment / fare / fee / GST | Send the test email to |
| admin_app | settingsTestRunning | payment / fare / fee / GST | Testing… |
| admin_app | settingsTemplateLanguage | payment / fare / fee / GST | Language code of {name} (from WhatsApp Manager) |
| admin_app | opdTabPayout | payment / fare / fee / GST | Commission and payout |
| admin_app | opdPayoutTitle | payment / fare / fee / GST | Payout |
| admin_app | opdPayoutEmpty | payment / fare / fee / GST | Payout mode and bank details are not set up yet. |
| admin_app | opColPayout | payment / fare / fee / GST | Payout |
| admin_app | opFilterPayoutMode | payment / fare / fee / GST | Payout mode |
| admin_app | opPayoutAuto | payment / fare / fee / GST | Automatic |
| admin_app | opPayoutManual | payment / fare / fee / GST | Manual |
| admin_app | opdPayoutMode | payment / fare / fee / GST | Mode |
| admin_app | opdPayoutAuto | payment / fare / fee / GST | Automatic (Razorpay Route) |
| admin_app | opdPayoutManual | payment / fare / fee / GST | Manual settlement |
| admin_app | opdChangeMode | payment / fare / fee / GST | Change payout mode |
| admin_app | opdModeTitle | payment / fare / fee / GST | Payout mode - {name} |
| admin_app | opdModeField | payment / fare / fee / GST | Payout mode |
| admin_app | opdModeAutoOption | payment / fare / fee / GST | Automatic - Razorpay Route splits each payment |
| admin_app | opdModeSaved | payment / fare / fee / GST | Payout mode saved. |
| admin_app | commTabCalc | payment / fare / fee / GST | Price calculator |
| admin_app | commCalcTitle | payment / fare / fee / GST | Price calculator |
| admin_app | commFare | payment / fare / fee / GST | Operator fare per seat (Rs) |
| admin_app | commAmtOperatorFare | payment / fare / fee / GST | Operator fare |
| admin_app | commAmtCommission | payment / fare / fee / GST | Abra commission |
| admin_app | commAmtFareShown | payment / fare / fee / GST | Fare shown to customer |
| admin_app | commAmtGst | payment / fare / fee / GST | GST ({pct}%) |
| admin_app | commAmtFee | payment / fare / fee / GST | Convenience fee |
| admin_app | commAmtCustomer | payment / fare / fee / GST | Customer pays |
| admin_app | commAmtOperator | payment / fare / fee / GST | Operator receives |
| admin_app | commCalcEmpty | payment / fare / fee / GST | Fill in the fare and press Calculate. |
| admin_app | settingsTabIntegrations | payment / fare / fee / GST | Integrations |
| admin_app | settingsTabCompany | payment / fare / fee / GST | Company |
| admin_app | settingsTabBookingRules | payment / fare / fee / GST | Booking rules |
| admin_app | settingsTabSecurity | payment / fare / fee / GST | Security |
| admin_app | settingsTabTemplates | payment / fare / fee / GST | Message templates |
| admin_app | settingsCompanyGstin | payment / fare / fee / GST | GSTIN |
| admin_app | settingsMfaRequired | payment / fare / fee / GST | Two-step verification required for all staff |
| admin_app | settingsTplColMessage | payment / fare / fee / GST | Message |
| admin_app | settingsTplColChannels | payment / fare / fee / GST | Channels |
| admin_app | settingsTplColLanguages | payment / fare / fee / GST | Languages |
| admin_app | settingsTplPreview | payment / fare / fee / GST | Preview |
| admin_app | settingsTplPreviewTitle | payment / fare / fee / GST | Message preview |
| admin_app | settingsSectionRazorpay | payment / fare / fee / GST | Razorpay |
| admin_app | settingsSectionRazorpayHint | payment / fare / fee / GST | Customer payments and payouts |
| admin_app | msgStatSentToday | payment / fare / fee / GST | Sent today |
| admin_app | msgStatWhatsApp | payment / fare / fee / GST | WhatsApp messages |
| admin_app | msgStatEmails | payment / fare / fee / GST | Emails |
| admin_app | msgStatFailed | payment / fare / fee / GST | Failed |
| admin_app | msgStatusSent | payment / fare / fee / GST | SENT |
| admin_app | msgStatusFailed | payment / fare / fee / GST | FAILED |
| admin_app | msgStatusQueued | payment / fare / fee / GST | QUEUED |
| admin_app | msgStatusSkipped | payment / fare / fee / GST | SKIPPED |
| admin_app | msgKindPaymentFailed | payment / fare / fee / GST | Payment failed |
| admin_app | msgKindBoardingStarted | payment / fare / fee / GST | Boarding started |
| admin_app | msgEmptyMessage | payment / fare / fee / GST | Messages appear here when a customer books, pays, cancels or a trip is delayed. |
| client_portal | mfaRecoveryCode | payment / fare / fee / GST | Recovery code |
| client_portal | mfaRecoverySubtitle | payment / fare / fee / GST | Enter one of your recovery codes. Each code works once. |
| shared | commonOk | commission / payout / settlement / bank | OK |
| shared | commonClose | commission / payout / settlement / bank | Close |
| shared | commonContinue | commission / payout / settlement / bank | Continue |
| shared | commonBack | commission / payout / settlement / bank | Back |
| shared | commonSave | commission / payout / settlement / bank | Save |
| shared | commonRetry | commission / payout / settlement / bank | Try again |
| shared | commonLoading | commission / payout / settlement / bank | Loading… |
| shared | commonSignIn | commission / payout / settlement / bank | Sign in |
| shared | commonSignOut | commission / payout / settlement / bank | Sign out |
| shared | commonRequestReference | commission / payout / settlement / bank | Reference: {requestId} |
| shared | commonRetryInSeconds | commission / payout / settlement / bank | {count, plural, one{Try again in # second} other{Try again in # seconds}} |
| admin_app | opdCommissionTitle | commission / payout / settlement / bank | Commission |
| admin_app | opdCommissionEmpty | commission / payout / settlement / bank | No commission rule just for this operator yet. Commission rules are set up with the supply and commercial terms. |
| admin_app | opdBankHolder | commission / payout / settlement / bank | Account holder |
| admin_app | opdBankAccount | commission / payout / settlement / bank | Bank account |
| admin_app | opdBankIfsc | commission / payout / settlement / bank | IFSC |
| admin_app | opdBankStatus | commission / payout / settlement / bank | Bank status |
| admin_app | opdBankCheck | commission / payout / settlement / bank | Checked |
| admin_app | opdBankNone | commission / payout / settlement / bank | No bank account added yet. The operator adds it in the client portal. |
| admin_app | opdBankPending | commission / payout / settlement / bank | Pending |
| admin_app | opdBankVerifiedLabel | commission / payout / settlement / bank | Verified |
| admin_app | opdBankFailedLabel | commission / payout / settlement / bank | Failed |
| admin_app | opdModeManualOption | commission / payout / settlement / bank | Manual - Abra collects and settles each cycle |
| admin_app | opdModeHint | commission / payout / settlement / bank | Automatic needs a verified bank account. Existing unpaid settlements keep their old mode. |
| admin_app | opdModeSave | commission / payout / settlement / bank | Save |
| admin_app | opdVerifyBank | commission / payout / settlement / bank | Verify bank |
| admin_app | opdVerifyTitle | commission / payout / settlement / bank | Verify bank account - {name} |
| admin_app | opdVerifyOutcome | commission / payout / settlement / bank | Result of the check |
| admin_app | opdVerifyPassed | commission / payout / settlement / bank | Verified - the account matches |
| admin_app | opdVerifyFailedOption | commission / payout / settlement / bank | Failed - it does not match |
| admin_app | opdVerifyNote | commission / payout / settlement / bank | What you checked (a failure reason is shown to the owner) |
| admin_app | opdVerifyHint | commission / payout / settlement / bank | Compare the account holder and number with the bank proof the operator uploaded. |
| admin_app | opdVerifySave | commission / payout / settlement / bank | Record result |
| admin_app | opdBankMarkedVerified | commission / payout / settlement / bank | Bank account marked verified. |
| admin_app | opdBankMarkedFailed | commission / payout / settlement / bank | Bank account marked failed. The owner is told why. |
| admin_app | navCommission | commission / payout / settlement / bank | Commission |
| admin_app | hintCommission | commission / payout / settlement / bank | Set what Abra earns on each booking. Operators can see it but not change it. |
| admin_app | commCrumbGroup | commission / payout / settlement / bank | Commercial |
| admin_app | commTabRules | commission / payout / settlement / bank | Rules |
| admin_app | commTabHistory | commission / payout / settlement / bank | Change history |
| admin_app | commRuleOrder | commission / payout / settlement / bank | Order of rules: operator, then route, then bus type, then the default. Changes apply to new bookings only. Old bookings keep what they were sold with. |
| admin_app | commDefaultTitle | commission / payout / settlement / bank | Default rule |
| admin_app | commDefaultHint | commission / payout / settlement / bank | Used when nothing more specific applies |
| admin_app | commDefaultNotSaved | commission / payout / settlement / bank | Not saved yet |
| admin_app | commChange | commission / payout / settlement / bank | Change |
| admin_app | commSearch | commission / payout / settlement / bank | Search |
| admin_app | commAppliesTo | commission / payout / settlement / bank | Applies to |
| admin_app | commStatus | commission / payout / settlement / bank | Status |
| admin_app | commScopeOperator | commission / payout / settlement / bank | Operator |
| admin_app | commScopeRoute | commission / payout / settlement / bank | Route |
| admin_app | commScopeBusType | commission / payout / settlement / bank | Bus type |
| admin_app | commFormScopeOperator | commission / payout / settlement / bank | One operator |
| admin_app | commFormScopeRoute | commission / payout / settlement / bank | One route |
| admin_app | commFormScopeBusType | commission / payout / settlement / bank | One bus type |
| admin_app | commStatusActive | commission / payout / settlement / bank | Active |
| admin_app | commStatusInactive | commission / payout / settlement / bank | Inactive |
| admin_app | commNewRule | commission / payout / settlement / bank | New rule |
| admin_app | commColId | commission / payout / settlement / bank | ID |
| admin_app | commColTarget | commission / payout / settlement / bank | Target |
| admin_app | commColCommission | commission / payout / settlement / bank | Commission |
| admin_app | commColFrom | commission / payout / settlement / bank | Effective from |
| admin_app | commColVersion | commission / payout / settlement / bank | Version |
| admin_app | commColNote | commission / payout / settlement / bank | Agreed note |
| admin_app | commColActions | commission / payout / settlement / bank | Actions |
| admin_app | commEdit | commission / payout / settlement / bank | Edit |
| admin_app | commView | commission / payout / settlement / bank | View |
| admin_app | commDelete | commission / payout / settlement / bank | Delete |
| admin_app | commDeactivate | commission / payout / settlement / bank | Deactivate |
| admin_app | commActivate | commission / payout / settlement / bank | Activate |
| admin_app | commResults | commission / payout / settlement / bank | {n} results |
| admin_app | commPage | commission / payout / settlement / bank | Page {page} of {pages} |
| admin_app | commPrevious | commission / payout / settlement / bank | Previous |
| admin_app | commNext | commission / payout / settlement / bank | Next |
| admin_app | commTableView | commission / payout / settlement / bank | Table |
| admin_app | commListView | commission / payout / settlement / bank | List |
| admin_app | commDefaultDialogTitle | commission / payout / settlement / bank | Default commission |
| admin_app | commType | commission / payout / settlement / bank | Type |
| admin_app | commTypePercent | commission / payout / settlement / bank | Percentage |
| admin_app | commTypeFlat | commission / payout / settlement / bank | Flat per seat |
| admin_app | commValue | commission / payout / settlement / bank | Value |
| admin_app | commValueHint | commission / payout / settlement / bank | Percent, or rupees per seat |
| admin_app | commValueDefaultLabel | commission / payout / settlement / bank | Value (percent, or rupees per seat) |
| admin_app | commSave | commission / payout / settlement / bank | Save |
| admin_app | commNewRuleTitle | commission / payout / settlement / bank | New commission rule |
| admin_app | commEditRuleTitle | commission / payout / settlement / bank | Edit rule {id} |
| admin_app | commWhichOne | commission / payout / settlement / bank | Which one |
| admin_app | commNote | commission / payout / settlement / bank | Agreed note |
| admin_app | commNoteHint | commission / payout / settlement / bank | How was this agreed? |
| admin_app | commSaveRule | commission / payout / settlement / bank | Save rule |
| admin_app | commSaveVersion | commission / payout / settlement / bank | Save as new version |
| admin_app | commViewTitle | commission / payout / settlement / bank | {id} |
| admin_app | commVersions | commission / payout / settlement / bank | Versions |
| admin_app | commVersionLine | commission / payout / settlement / bank | v{version}: {commission}, from {date} |
| admin_app | commErrPercent | commission / payout / settlement / bank | Percentage must be 0 to 40 |
| admin_app | commErrValue | commission / payout / settlement / bank | Enter a value |
| admin_app | commErrDate | commission / payout / settlement / bank | Pick a date |
| admin_app | commErrTarget | commission / payout / settlement / bank | Choose which one |
| admin_app | commSavedRule | commission / payout / settlement / bank | Commission rule saved |
| admin_app | commDefaultSaved | commission / payout / settlement / bank | Default saved. New bookings only. |
| admin_app | commRuleOn | commission / payout / settlement / bank | Rule active |
| admin_app | commRuleOff | commission / payout / settlement / bank | Rule inactive |
| admin_app | commDeleted | commission / payout / settlement / bank | Deleted {id} |
| admin_app | commUndo | commission / payout / settlement / bank | Undo |
| admin_app | commRestored | commission / payout / settlement / bank | Rule restored |
| admin_app | commRestoredOff | commission / payout / settlement / bank | Restored, but switched off: another rule is active for this target. |
| admin_app | commDeleteTitle | commission / payout / settlement / bank | Delete {id}? |
| admin_app | commDeleteMessage | commission / payout / settlement / bank | This removes it from every list. You can undo for a few seconds. |
| admin_app | commSeats | commission / payout / settlement / bank | Seats |
| admin_app | commOperator | commission / payout / settlement / bank | Operator |
| admin_app | commRoute | commission / payout / settlement / bank | Route |
| admin_app | commBusType | commission / payout / settlement / bank | Bus type |
| admin_app | commNotChosen | commission / payout / settlement / bank | Not chosen |
| admin_app | commCalculate | commission / payout / settlement / bank | Calculate |
| admin_app | commResultTitle | commission / payout / settlement / bank | Result |
| admin_app | commRuleUsed | commission / payout / settlement / bank | Rule used: {rule} - {scope} - {target} ({commission}) |
| admin_app | commSeatsRange | commission / payout / settlement / bank | Seats must be 1 to 6 |
| admin_app | commHistoryEmpty | commission / payout / settlement / bank | No changes yet |
| admin_app | commHistoryEmptyHint | commission / payout / settlement / bank | Every change to a rule or the default appears here. |
| admin_app | commEmptyTitle | commission / payout / settlement / bank | Nothing here yet |
| admin_app | commEmptyMessage | commission / payout / settlement / bank | New items will appear here. |
| admin_app | commResultOne | commission / payout / settlement / bank | 1 result |
| admin_app | commClear | commission / payout / settlement / bank | Clear |
| admin_app | commExportCsv | commission / payout / settlement / bank | Export CSV |
| admin_app | commClose | commission / payout / settlement / bank | Close |
| admin_app | commEmptyFilteredTitle | commission / payout / settlement / bank | No results for these filters |
| admin_app | commEmptyFiltered | commission / payout / settlement / bank | Try a different search or clear the filters. |
| admin_app | commClearFilters | commission / payout / settlement / bank | Clear filters |
| admin_app | commDefaultFallback | commission / payout / settlement / bank | Used when nothing more specific applies. Not saved yet: press Change to set it. |
| customer_app | authAgreeBefore | legal / terms / privacy | I agree to the  |
| customer_app | authAgreeAnd | legal / terms / privacy |  and  |
| customer_app | authTermsNote | legal / terms / privacy | By continuing, you agree to our terms and privacy policy: |
| customer_app | infoTermsTitle | legal / terms / privacy | Terms & Conditions |
| customer_app | infoPrivacyTitle | legal / terms / privacy | Privacy Policy |
| customer_app | offersTermsApply | legal / terms / privacy | Terms apply |
| customer_app | offersTermsTitle | legal / terms / privacy | Offer terms |
| shared | stateUnauthorizedTitle | permission / access / account security | Sign in required |
| shared | stateUnauthorizedMessage | permission / access / account security | Please sign in to continue. |
| shared | stateForbiddenTitle | permission / access / account security | No access |
| shared | stateForbiddenMessage | permission / access / account security | You do not have permission to view this. |
| shared | validationPasswordTooShort | permission / access / account security | Use at least {min} characters. |
| shared | validationPasswordTooLong | permission / access / account security | Use at most {max} characters. |
| shared | validationPasswordTooSimple | permission / access / account security | Choose a password that is harder to guess. |
| shared | validationPasswordContainsIdentifier | permission / access / account security | Your password must not contain your email address or phone number. |
| customer_app | authErrorCodeIncorrect | permission / access / account security | That code is incorrect. Please try again. |
| customer_app | authErrorCodeExpired | permission / access / account security | That code has expired. Please request a new one. |
| customer_app | authErrorTooManyAttempts | permission / access / account security | Too many attempts. Please try again later. |
| customer_app | authErrorNotCustomerAccount | permission / access / account security | This number belongs to an account that cannot sign in to this app. |
| customer_app | authErrorAccountDisabled | permission / access / account security | This account has been disabled. Please contact support. |
| customer_app | authErrorDeliveryFailed | permission / access / account security | We could not send the code. Please try again shortly. |
| customer_app | authErrorTwoStepNotSupported | permission / access / account security | This account uses two-step verification, which this app does not support yet. |
| admin_app | signInErrorCredentials | permission / access / account security | The email or password is incorrect. |
| admin_app | signInErrorLocked | permission / access / account security | Too many attempts. Try again later. |
| admin_app | signInErrorDisabled | permission / access / account security | This account has been disabled. |
| admin_app | mfaTitle | permission / access / account security | Two-step verification |
| admin_app | mfaSubtitle | permission / access / account security | Enter the 6-digit code from your authenticator app. |
| admin_app | mfaCode | permission / access / account security | Verification code |
| admin_app | mfaUseRecovery | permission / access / account security | Use a recovery code |
| admin_app | mfaUseApp | permission / access / account security | Use the authenticator app |
| admin_app | mfaVerify | permission / access / account security | Verify |
| admin_app | mfaErrorInvalid | permission / access / account security | That code is incorrect or has expired. |
| admin_app | mfaBack | permission / access / account security | Back to sign in |
| admin_app | accessNotStaffTitle | permission / access / account security | This account cannot use the management app |
| admin_app | accessNotStaffMessage | permission / access / account security | Sign in with a staff or operator account. |
| admin_app | accessMfaSetupTitle | permission / access / account security | Two-step verification must be set up |
| admin_app | accessMfaSetupMessage | permission / access / account security | This account must set up two-step verification before it can be used. Setting it up in this app is not available yet; ask a platform administrator. |
| admin_app | accessNoSectionsTitle | permission / access / account security | Nothing to manage |
| admin_app | accessNoSectionsMessage | permission / access / account security | Your account has no access to any management section. |
| admin_app | accessPermissionsFailedTitle | permission / access / account security | Your access could not be loaded |
| admin_app | operatorSuspended | permission / access / account security | Suspended |
| admin_app | signInBrandPointAccess | permission / access / account security | Access by permission and operator |
| admin_app | settingsStatusDisabled | permission / access / account security | Turned off |
| admin_app | settingsReadOnly | permission / access / account security | You can view these settings. Only a Super Admin can change them. |
| admin_app | kycReadOnly | permission / access / account security | You can view this configuration. Editing requires permission to manage documents. |
| admin_app | fieldAccessToken | permission / access / account security | Access token |
| admin_app | opdSuspend | permission / access / account security | Suspend |
| admin_app | opdSuspendTitle | permission / access / account security | Suspend {name} |
| admin_app | opdSuspendBody | permission / access / account security | New sales stop at once and their trips disappear from search. {bookings} existing confirmed bookings on {trips} upcoming trips are kept and still run. |
| admin_app | opdSuspendReason | permission / access / account security | Reason (shown to the owner) |
| admin_app | opdSuspendProof | permission / access / account security | What you checked (kept for Abra only, optional) |
| admin_app | opdSuspended | permission / access / account security | {name} suspended. |
| admin_app | settingsSecurityTitle | permission / access / account security | Staff security |
| admin_app | settingsSessionMinutes | permission / access / account security | Sign out after (minutes of no activity) |
| admin_app | settingsPasswordDays | permission / access / account security | Ask for a new password every (days) |
| client_portal | accessMfaSetupMessage | permission / access / account security | This account must set up two-step verification before it can be used. Setting it up in this app is not available yet; ask a platform administrator. |
| client_portal | accessMfaSetupTitle | permission / access / account security | Two-step verification must be set up |
| client_portal | accessNoSectionsMessage | permission / access / account security | Your account cannot open the portal. Contact Abra Travels support. |
| client_portal | accessNoSectionsTitle | permission / access / account security | No access yet |
| client_portal | accessNotStaffMessage | permission / access / account security | Sign out, then sign in with the email from your invitation. |
| client_portal | accessNotStaffTitle | permission / access / account security | This is not a bus owner account |
| client_portal | accessPermissionsFailedTitle | permission / access / account security | Your access could not be loaded |
| client_portal | inviteHelp | permission / access / account security | At least 10 characters. A phrase only you know works well. |
| client_portal | inviteMismatch | permission / access / account security | The two passwords are different. |
| client_portal | invitePassword | permission / access / account security | Choose a password |
| client_portal | invitePasswordShort | permission / access / account security | Use at least 10 characters. |
| client_portal | mfaBack | permission / access / account security | Back to sign in |
| client_portal | mfaCode | permission / access / account security | Verification code |
| client_portal | mfaErrorInvalid | permission / access / account security | That code is incorrect or has expired. |
| client_portal | mfaSubtitle | permission / access / account security | Enter the 6-digit code from your authenticator app. |
| client_portal | mfaTitle | permission / access / account security | Two-step verification |
| client_portal | mfaUseApp | permission / access / account security | Use the authenticator app |
| client_portal | mfaUseRecovery | permission / access / account security | Use a recovery code |
| client_portal | mfaVerify | permission / access / account security | Verify |
| client_portal | signInErrorCredentials | permission / access / account security | The email or password is incorrect. |
| client_portal | signInErrorDisabled | permission / access / account security | This account has been disabled. |
| client_portal | signInErrorLocked | permission / access / account security | Too many attempts. Try again later. |
| admin_app | settingsHoldSeconds | booking rules (money impact) | Seat hold time (seconds) |
| admin_app | settingsHoldSecondsHint | booking rules (money impact) | 600 = 10 minutes |
| admin_app | settingsMaxSeats | booking rules (money impact) | Most seats per booking |
| admin_app | settingsCutoffMinutes | booking rules (money impact) | Stop sales before departure (minutes) |
| admin_app | settingsAdvanceDays | booking rules (money impact) | Book up to (days ahead) |
| admin_app | settingsBookingNotice | booking rules (money impact) | Changing these needs a reason and is written to the audit log. The customer app reads them on start. |
