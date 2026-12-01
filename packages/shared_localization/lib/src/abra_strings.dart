/// Keys of the shared messages (`l10n/app_en.arb` is the reference).
///
/// Naming: `<area><Meaning>` in lower camel case — `common…` for words used
/// everywhere, `state…` for screen states, `validation…` for form errors,
/// `assistant…` for the assistant's server texts, `intro…` for the welcome
/// page, the tour and the "welcome back" screen.
/// Each app adds its own keys in its own resource files with its own
/// prefix. `abra_strings_test.dart` checks that this list and the English
/// resource contain exactly the same keys.
abstract final class AbraStrings {
  static const commonOk = 'commonOk';
  static const commonCancel = 'commonCancel';
  static const commonClose = 'commonClose';
  static const commonContinue = 'commonContinue';
  static const commonBack = 'commonBack';
  static const commonSave = 'commonSave';
  static const commonRetry = 'commonRetry';
  static const commonLoading = 'commonLoading';
  static const commonSignIn = 'commonSignIn';
  static const commonSignOut = 'commonSignOut';
  static const commonRefresh = 'commonRefresh';
  static const commonRefreshFailed = 'commonRefreshFailed';

  /// The Table | List view switch (`AbraViewSwitch`).
  static const commonViewTable = 'commonViewTable';
  static const commonViewList = 'commonViewList';
  static const commonViewSwitchLabel = 'commonViewSwitchLabel';

  /// Argument: `requestId`.
  static const commonRequestReference = 'commonRequestReference';

  /// Plural. Argument: `count`.
  static const commonRetryInSeconds = 'commonRetryInSeconds';

  static const languageFollowDevice = 'languageFollowDevice';

  static const stateEmptyTitle = 'stateEmptyTitle';
  static const stateEmptyMessage = 'stateEmptyMessage';
  static const stateErrorTitle = 'stateErrorTitle';
  static const stateErrorMessage = 'stateErrorMessage';
  static const stateNetworkTitle = 'stateNetworkTitle';
  static const stateNetworkMessage = 'stateNetworkMessage';
  static const stateTimeoutTitle = 'stateTimeoutTitle';
  static const stateTimeoutMessage = 'stateTimeoutMessage';
  static const stateServerTitle = 'stateServerTitle';
  static const stateServerMessage = 'stateServerMessage';
  static const stateUnauthorizedTitle = 'stateUnauthorizedTitle';
  static const stateUnauthorizedMessage = 'stateUnauthorizedMessage';
  static const stateForbiddenTitle = 'stateForbiddenTitle';
  static const stateForbiddenMessage = 'stateForbiddenMessage';
  static const stateNotFoundTitle = 'stateNotFoundTitle';
  static const stateNotFoundMessage = 'stateNotFoundMessage';
  static const stateSessionExpiredTitle = 'stateSessionExpiredTitle';
  static const stateSessionExpiredMessage = 'stateSessionExpiredMessage';
  static const stateRateLimitedTitle = 'stateRateLimitedTitle';
  static const stateRateLimitedMessage = 'stateRateLimitedMessage';
  static const stateSuccessTitle = 'stateSuccessTitle';

  static const validationRequired = 'validationRequired';
  static const validationInvalidPhone = 'validationInvalidPhone';
  static const validationInvalidEmail = 'validationInvalidEmail';

  /// Argument: `min`.
  static const validationPasswordTooShort = 'validationPasswordTooShort';

  /// Argument: `max`.
  static const validationPasswordTooLong = 'validationPasswordTooLong';
  static const validationPasswordTooSimple = 'validationPasswordTooSimple';
  static const validationPasswordContainsIdentifier =
      'validationPasswordContainsIdentifier';
  static const validationInvalidCode = 'validationInvalidCode';
  static const validationNameTooShort = 'validationNameTooShort';
  static const validationNameTooLong = 'validationNameTooLong';

  /// Server texts: the backend's assistant reads these (development answers and the assistant
  /// on WhatsApp) through the backend catalogue; no app screen shows them.
  static const assistantDevProposal = 'assistantDevProposal';
  static const assistantDevNoUnread = 'assistantDevNoUnread';
  static const assistantDevUnread = 'assistantDevUnread';
  static const assistantDevFullAccess = 'assistantDevFullAccess';
  static const assistantDevAccessAreas = 'assistantDevAccessAreas';
  static const assistantDevAccessNone = 'assistantDevAccessNone';
  static const assistantDevYouAre = 'assistantDevYouAre';
  static const assistantDevSignedInUser = 'assistantDevSignedInUser';
  static const assistantDevHelp = 'assistantDevHelp';
  static const assistantDevHelpExamples = 'assistantDevHelpExamples';
  static const assistantDevNoAnswer = 'assistantDevNoAnswer';
  static const assistantDevAskDelayMinutes = 'assistantDevAskDelayMinutes';
  static const assistantDevAskDelayReason = 'assistantDevAskDelayReason';
  static const assistantDevNotFound = 'assistantDevNotFound';
  static const assistantDevCannotNow = 'assistantDevCannotNow';
  static const assistantDevSearchFailed = 'assistantDevSearchFailed';
  static const assistantWhatsappProposal = 'assistantWhatsappProposal';
  static const assistantWhatsappConfirmPrompt = 'assistantWhatsappConfirmPrompt';
  static const assistantWhatsappConfirmHint = 'assistantWhatsappConfirmHint';
  static const assistantWhatsappDeclined = 'assistantWhatsappDeclined';
  static const assistantWhatsappExpired = 'assistantWhatsappExpired';
  static const assistantWhatsappNothingWaiting = 'assistantWhatsappNothingWaiting';
  static const assistantWhatsappOneAtATime = 'assistantWhatsappOneAtATime';
  static const assistantWhatsappGuestNote = 'assistantWhatsappGuestNote';
  static const assistantWhatsappVoiceNotSupported = 'assistantWhatsappVoiceNotSupported';
  static const assistantWhatsappTextOnly = 'assistantWhatsappTextOnly';
  static const assistantWhatsappLateTitle = 'assistantWhatsappLateTitle';
  static const assistantWhatsappLateBody = 'assistantWhatsappLateBody';

  /// Every key above.
  // Sharing (shared_ui AbraShareActions)
  static const commonShareCopy = 'commonShareCopy';
  static const commonShareCopyLink = 'commonShareCopyLink';
  static const commonShareCopied = 'commonShareCopied';
  static const commonShareLinkCopied = 'commonShareLinkCopied';
  static const commonShareWhatsApp = 'commonShareWhatsApp';
  static const commonShareWhatsAppHint = 'commonShareWhatsAppHint';
  static const commonShareEmail = 'commonShareEmail';
  static const commonShareEmailHint = 'commonShareEmailHint';
  static const commonShareWhatsAppFallback = 'commonShareWhatsAppFallback';
  static const commonShareEmailFallback = 'commonShareEmailFallback';

  // The welcome page, the tour and the "welcome back" screen of every app.
  static const introTakeTour = 'introTakeTour';
  static const introSkip = 'introSkip';
  static const introNext = 'introNext';

  /// Arguments: `current`, `total`.
  static const introStepOf = 'introStepOf';

  /// Argument: `name`.
  static const introWelcomeBackName = 'introWelcomeBackName';
  static const introWelcomeBack = 'introWelcomeBack';
  static const introYourDay = 'introYourDay';
  static const introTourLabel = 'introTourLabel';
  static const busDocsTitle = 'busDocsTitle';
  static const busDocsNone = 'busDocsNone';
  static const busDocMissing = 'busDocMissing';
  static const busDocExpired = 'busDocExpired';
  static const busDocExpiresToday = 'busDocExpiresToday';
  static const busDocExpiring = 'busDocExpiring';
  static const busDocValid = 'busDocValid';
  static const busDocFiles = 'busDocFiles';
  static const busDocTypeRc = 'busDocTypeRc';
  static const busDocTypeInsurance = 'busDocTypeInsurance';
  static const busDocTypePermit = 'busDocTypePermit';
  static const busDocTypeFitness = 'busDocTypeFitness';
  static const busDocTypePollution = 'busDocTypePollution';
  static const busDocTypeRoadTax = 'busDocTypeRoadTax';
  static const busDocTypeOther = 'busDocTypeOther';
  static const seatMapTitle = 'seatMapTitle';
  static const seatMapNotSaved = 'seatMapNotSaved';
  static const seatMapLowerDeck = 'seatMapLowerDeck';
  static const seatMapUpperDeck = 'seatMapUpperDeck';
  static const seatMapFront = 'seatMapFront';
  static const seatMapLadies = 'seatMapLadies';
  static const seatMapSleeper = 'seatMapSleeper';
  static const seatMapSeat = 'seatMapSeat';
  static const seatMapBlocked = 'seatMapBlocked';

  static const stateNoPermission = 'stateNoPermission';
  static const stateNoLongerAvailable = 'stateNoLongerAvailable';

  static const commonAssistant = 'commonAssistant';
  static const commonSwitchToLightMode = 'commonSwitchToLightMode';
  static const commonSwitchToDarkMode = 'commonSwitchToDarkMode';
  static const commonAccount = 'commonAccount';
  static const commonNotifications = 'commonNotifications';
  static const commonUnreadNotifications = 'commonUnreadNotifications';

  static const Set<String> all = <String>{
    commonOk,
    commonCancel,
    commonClose,
    commonContinue,
    commonBack,
    commonSave,
    commonRetry,
    commonLoading,
    commonSignIn,
    commonSignOut,
    commonViewTable,
    commonViewList,
    commonViewSwitchLabel,
    commonRefresh,
    commonRefreshFailed,
    commonRequestReference,
    commonRetryInSeconds,
    languageFollowDevice,
    stateEmptyTitle,
    stateEmptyMessage,
    stateErrorTitle,
    stateErrorMessage,
    stateNetworkTitle,
    stateNetworkMessage,
    stateTimeoutTitle,
    stateTimeoutMessage,
    stateServerTitle,
    stateServerMessage,
    stateUnauthorizedTitle,
    stateUnauthorizedMessage,
    stateForbiddenTitle,
    stateForbiddenMessage,
    stateNotFoundTitle,
    stateNotFoundMessage,
    stateSessionExpiredTitle,
    stateSessionExpiredMessage,
    stateRateLimitedTitle,
    stateRateLimitedMessage,
    stateSuccessTitle,
    validationRequired,
    validationInvalidPhone,
    validationInvalidEmail,
    validationPasswordTooShort,
    validationPasswordTooLong,
    validationPasswordTooSimple,
    validationPasswordContainsIdentifier,
    validationInvalidCode,
    validationNameTooShort,
    validationNameTooLong,
      assistantDevProposal,
    assistantDevNoUnread,
    assistantDevUnread,
    assistantDevFullAccess,
    assistantDevAccessAreas,
    assistantDevAccessNone,
    assistantDevYouAre,
    assistantDevSignedInUser,
    assistantDevHelp,
    assistantDevHelpExamples,
    assistantDevNoAnswer,
    assistantDevAskDelayMinutes,
    assistantDevAskDelayReason,
    assistantDevNotFound,
    assistantDevCannotNow,
    assistantDevSearchFailed,
    assistantWhatsappProposal,
    assistantWhatsappConfirmPrompt,
    assistantWhatsappConfirmHint,
    assistantWhatsappDeclined,
    assistantWhatsappExpired,
    assistantWhatsappNothingWaiting,
    assistantWhatsappOneAtATime,
    assistantWhatsappGuestNote,
    assistantWhatsappVoiceNotSupported,
    assistantWhatsappTextOnly,
    assistantWhatsappLateTitle,
    assistantWhatsappLateBody,
    commonShareCopy,
    commonShareCopyLink,
    commonShareCopied,
    commonShareLinkCopied,
    commonShareWhatsApp,
    commonShareWhatsAppHint,
    commonShareEmail,
    commonShareEmailHint,
    commonShareWhatsAppFallback,
    commonShareEmailFallback,
    introTakeTour,
    introSkip,
    introNext,
    introStepOf,
    introWelcomeBackName,
    introWelcomeBack,
    introYourDay,
    introTourLabel,
    stateNoPermission,
    stateNoLongerAvailable,
    busDocsTitle,
    busDocsNone,
    busDocMissing,
    busDocExpired,
    busDocExpiresToday,
    busDocExpiring,
    busDocValid,
    busDocFiles,
    busDocTypeRc,
    busDocTypeInsurance,
    busDocTypePermit,
    busDocTypeFitness,
    busDocTypePollution,
    busDocTypeRoadTax,
    busDocTypeOther,
    seatMapTitle,
    seatMapNotSaved,
    seatMapLowerDeck,
    seatMapUpperDeck,
    seatMapFront,
    seatMapLadies,
    seatMapSleeper,
    seatMapSeat,
    seatMapBlocked,
    commonAssistant,
    commonSwitchToLightMode,
    commonSwitchToDarkMode,
    commonAccount,
    commonNotifications,
    commonUnreadNotifications,
};
}
