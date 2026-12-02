/// Keys of the driver app's own messages (`l10n/driver_<locale>.arb`).
///
/// The text is in the ARB files, loaded at runtime with the shared
/// localization package (`AbraLocalizations.of(context).text(key)`), so the
/// driver app has the same 8 languages, English fallback and admin-edited
/// overrides as every other app. A test keeps this list identical to
/// `driver_en.arb`.
abstract final class DriverStrings {
  static const tabHome = 'driverTabHome';
  static const tabTrip = 'driverTabTrip';
  static const tabReports = 'driverTabReports';
  static const tabAlerts = 'driverTabAlerts';
  static const tabProfile = 'driverTabProfile';
  static const hello = 'driverHello';
  static const noTripToday = 'driverNoTripToday';
  static const tripsAppearHere = 'driverTripsAppearHere';
  static const upcomingTrips = 'driverUpcomingTrips';
  static const openTrip = 'driverOpenTrip';
  static const startBoarding = 'driverStartBoarding';
  static const startTrip = 'driverStartTrip';
  static const reportDelay = 'driverReportDelay';
  static const endTrip = 'driverEndTrip';
  static const resumeTrip = 'driverResumeTrip';
  static const checkIn = 'driverCheckIn';
  static const checkedIn = 'driverCheckedIn';
  static const scanTicket = 'driverScanTicket';
  static const verifyCheckIn = 'driverVerifyCheckIn';
  static const reportDelayTitle = 'driverReportDelayTitle';
  static const howLate = 'driverHowLate';
  static const delayReason = 'driverDelayReason';
  static const confirmNotify = 'driverConfirmNotify';
  static const traffic = 'driverTraffic';
  static const breakdown = 'driverBreakdown';
  static const weather = 'driverWeather';
  static const policeCheck = 'driverPoliceCheck';
  static const passengers = 'driverPassengers';
  static const boardingAt = 'driverBoardingAt';
  static const noPassengers = 'driverNoPassengers';
  static const locationActive = 'driverLocationActive';
  static const progressCovered = 'driverProgressCovered';
  static const nextStop = 'driverNextStop';
  static const gpsLive = 'driverGpsLive';
  static const sosTitle = 'driverSosTitle';
  static const whatHappened = 'driverWhatHappened';
  static const sendSos = 'driverSendSos';
  static const sosAccident = 'driverSosAccident';
  static const sosBreakdown = 'driverSosBreakdown';
  static const sosMedical = 'driverSosMedical';
  static const sosThreat = 'driverSosThreat';
  static const reportsIntro = 'driverReportsIntro';
  static const toSend = 'driverToSend';
  static const reportNow = 'driverReportNow';
  static const sentByYou = 'driverSentByYou';
  static const saveDraft = 'driverSaveDraft';
  static const sendReport = 'driverSendReport';
  static const attachReceipt = 'driverAttachReceipt';
  static const receiptAttached = 'driverReceiptAttached';
  static const profile = 'driverProfile';
  static const licence = 'driverLicence';
  static const validTill = 'driverValidTill';
  static const company = 'driverCompany';
  static const phone = 'driverPhone';
  static const tripsDone = 'driverTripsDone';
  static const upcoming = 'driverUpcoming';
  static const signOut = 'driverSignOut';
  static const language = 'driverLanguage';
  static const notificationsTitle = 'driverNotificationsTitle';
  static const markAllRead = 'driverMarkAllRead';
  static const noNotifications = 'driverNoNotifications';
  static const aiGreeting = 'driverAiGreeting';
  static const aiNextStop = 'driverAiNextStop';
  static const aiWhoMissing = 'driverAiWhoMissing';
  static const aiHowManyBoard = 'driverAiHowManyBoard';
  static const aiReportDelay = 'driverAiReportDelay';
  static const aiTripSummary = 'driverAiTripSummary';

  static const welcomeCaption = 'driverWelcomeCaption';
  static const welcomeHeroLine1 = 'driverWelcomeHeroLine1';
  static const welcomeHeroLine2 = 'driverWelcomeHeroLine2';
  static const welcomeHeroLine3 = 'driverWelcomeHeroLine3';
  static const welcomeHeroSupporting = 'driverWelcomeHeroSupporting';
  static const welcomeTripsTitle = 'driverWelcomeTripsTitle';
  static const welcomeTripsTagline = 'driverWelcomeTripsTagline';
  static const welcomeTripsBody = 'driverWelcomeTripsBody';
  static const welcomeTripsPoint1 = 'driverWelcomeTripsPoint1';
  static const welcomeTripsPoint2 = 'driverWelcomeTripsPoint2';
  static const welcomeTripsPoint3 = 'driverWelcomeTripsPoint3';
  static const welcomePassengersTitle = 'driverWelcomePassengersTitle';
  static const welcomePassengersTagline = 'driverWelcomePassengersTagline';
  static const welcomePassengersBody = 'driverWelcomePassengersBody';
  static const welcomePassengersPoint1 = 'driverWelcomePassengersPoint1';
  static const welcomePassengersPoint2 = 'driverWelcomePassengersPoint2';
  static const welcomePassengersPoint3 = 'driverWelcomePassengersPoint3';
  static const welcomeChecklistTitle = 'driverWelcomeChecklistTitle';
  static const welcomeChecklistTagline = 'driverWelcomeChecklistTagline';
  static const welcomeChecklistBody = 'driverWelcomeChecklistBody';
  static const welcomeChecklistPoint1 = 'driverWelcomeChecklistPoint1';
  static const welcomeChecklistPoint2 = 'driverWelcomeChecklistPoint2';
  static const welcomeChecklistPoint3 = 'driverWelcomeChecklistPoint3';
  static const welcomeLiveTitle = 'driverWelcomeLiveTitle';
  static const welcomeLiveTagline = 'driverWelcomeLiveTagline';
  static const welcomeLiveBody = 'driverWelcomeLiveBody';
  static const welcomeLivePoint1 = 'driverWelcomeLivePoint1';
  static const welcomeLivePoint2 = 'driverWelcomeLivePoint2';
  static const welcomeLivePoint3 = 'driverWelcomeLivePoint3';
  static const welcomeSosTitle = 'driverWelcomeSosTitle';
  static const welcomeSosTagline = 'driverWelcomeSosTagline';
  static const welcomeSosBody = 'driverWelcomeSosBody';
  static const welcomeSosPoint1 = 'driverWelcomeSosPoint1';
  static const welcomeSosPoint2 = 'driverWelcomeSosPoint2';
  static const welcomeSosPoint3 = 'driverWelcomeSosPoint3';
  static const welcomeStatTripsToday = 'driverWelcomeStatTripsToday';
  static const welcomeStatPassengersToday = 'driverWelcomeStatPassengersToday';
  static const welcomeStatUpcoming = 'driverWelcomeStatUpcoming';

  static const welcomeBrandName = 'driverWelcomeBrandName';
  static const myBuses = 'driverMyBuses';
  static const beforeYouStart = 'driverBeforeYouStart';

  static const phoneInvalid = 'driverPhoneInvalid';
  static const otpSentTo = 'driverOtpSentTo';
  static const otpSendFailed = 'driverOtpSendFailed';
  static const codeRequired = 'driverCodeRequired';
  static const codeFailed = 'driverCodeFailed';
  static const passwordRequired = 'driverPasswordRequired';
  static const signInFailed = 'driverSignInFailed';
  static const driversOnly = 'driverDriversOnly';
  static const chooseOwnPasswordFirst = 'driverChooseOwnPasswordFirst';
  static const choosePasswordTitle = 'driverChoosePasswordTitle';
  static const choosePasswordBody = 'driverChoosePasswordBody';
  static const newPassword = 'driverNewPassword';
  static const typeItAgain = 'driverTypeItAgain';
  static const passwordTooShort = 'driverPasswordTooShort';
  static const passwordsDiffer = 'driverPasswordsDiffer';
  static const passwordSaveFailed = 'driverPasswordSaveFailed';
  static const savePassword = 'driverSavePassword';
  static const brandDriver = 'driverBrandDriver';
  static const signInIntro = 'driverSignInIntro';
  static const loginTitle = 'driverLoginTitle';
  static const loginWithPassword = 'driverLoginWithPassword';
  static const loginWithCode = 'driverLoginWithCode';
  static const mobileNumber = 'driverMobileNumber';
  static const passwordLabel = 'driverPasswordLabel';
  static const hidePassword = 'driverHidePassword';
  static const showPassword = 'driverShowPassword';
  static const otpCodeLabel = 'driverOtpCodeLabel';
  static const otpCodeHint = 'driverOtpCodeHint';
  static const verifyStartShift = 'driverVerifyStartShift';
  static const sendCode = 'driverSendCode';
  static const changeNumber = 'driverChangeNumber';
  static const sosDial112 = 'driverSosDial112';
  static const sosSentNoLocation = 'driverSosSentNoLocation';
  static const sosSentWithLocation = 'driverSosSentWithLocation';
  static const sosFailed = 'driverSosFailed';
  static const sosCall112 = 'driverSosCall112';
  static const sosExplain = 'driverSosExplain';
  static const sosPhonePolice = 'driverSosPhonePolice';
  static const justNow = 'driverJustNow';
  static const minutesAgo = 'driverMinutesAgo';
  static const hoursAgo = 'driverHoursAgo';
  static const daysAgo = 'driverDaysAgo';
  static const notificationsLoadFailed = 'driverNotificationsLoadFailed';
  static const notificationsEmptyBody = 'driverNotificationsEmptyBody';

  static const retry = 'driverRetry';

  static const boardingStartedToast = 'driverBoardingStartedToast';
  static const boardingFailed = 'driverBoardingFailed';
  static const tripStartedToast = 'driverTripStartedToast';
  static const tripStartFailed = 'driverTripStartFailed';
  static const delayReportedToast = 'driverDelayReportedToast';
  static const delayFailed = 'driverDelayFailed';
  static const tripEndedToast = 'driverTripEndedToast';
  static const tripEndFailed = 'driverTripEndFailed';
  static const passengerCheckedIn = 'driverPassengerCheckedIn';
  static const checkInFailed = 'driverCheckInFailed';
  static const ticketVerified = 'driverTicketVerified';
  static const ticketInvalid = 'driverTicketInvalid';
  static const scanHelpNoCamera = 'driverScanHelpNoCamera';
  static const scanQr = 'driverScanQr';
  static const checkInDone = 'driverCheckInDone';
  static const pnrNotFound = 'driverPnrNotFound';
  static const pnrAlreadyIn = 'driverPnrAlreadyIn';
  static const busDocuments = 'driverBusDocuments';
  static const tripsLoadFailed = 'driverTripsLoadFailed';
  static const assignedTripsAppear = 'driverAssignedTripsAppear';
  static const noOtherTrips = 'driverNoOtherTrips';
  static const tripWord = 'driverTripWord';
  static const departsLine = 'driverDepartsLine';
  static const statusScheduled = 'driverStatusScheduled';
  static const statusBoardingOpen = 'driverStatusBoardingOpen';
  static const statusInTransit = 'driverStatusInTransit';
  static const statusDelayed = 'driverStatusDelayed';
  static const statusCompleted = 'driverStatusCompleted';
  static const statusCancelled = 'driverStatusCancelled';
  static const routeWord = 'driverRouteWord';
  static const busDepartsLine = 'driverBusDepartsLine';
  static const delayLine = 'driverDelayLine';
  static const startTripInTransit = 'driverStartTripInTransit';
  static const estimatedDelay = 'driverEstimatedDelay';
  static const minutesShort = 'driverMinutesShort';
  static const reasonLabel = 'driverReasonLabel';
  static const reasonRoadBlock = 'driverReasonRoadBlock';
  static const reasonPassengerMedical = 'driverReasonPassengerMedical';
  static const delayNoteLabel = 'driverDelayNoteLabel';
  static const delayNoteHint = 'driverDelayNoteHint';
  static const noActiveTripToday = 'driverNoActiveTripToday';
  static const manifestFailed = 'driverManifestFailed';
  static const passengersCount = 'driverPassengersCount';
  static const noBookedPassengers = 'driverNoBookedPassengers';
  static const passengerWord = 'driverPassengerWord';
  static const pnrSeatLine = 'driverPnrSeatLine';
  static const boardingLine = 'driverBoardingLine';
  static const scanTitle = 'driverScanTitle';
  static const scanHelp = 'driverScanHelp';
  static const scanHint = 'driverScanHint';
  static const driverWord = 'driverDriverWord';
  static const darkMode = 'driverDarkMode';
  static const darkActive = 'driverDarkActive';
  static const lightActive = 'driverLightActive';

  static const noConnection = 'driverNoConnection';
  static const noConnectionYours = 'driverNoConnectionYours';
  static const somethingWrong = 'driverSomethingWrong';
  static const signInAgain = 'driverSignInAgain';
  static const docExpiredOn = 'driverDocExpiredOn';
  static const docExpiresToday = 'driverDocExpiresToday';
  static const docExpiresInOneDay = 'driverDocExpiresInOneDay';
  static const docExpiresInDays = 'driverDocExpiresInDays';
  static const docValidTill = 'driverDocValidTill';
  static const busesLoadFailed = 'driverBusesLoadFailed';
  static const noBusYet = 'driverNoBusYet';
  static const noBusExplain = 'driverNoBusExplain';
  static const oneDocExpired = 'driverOneDocExpired';
  static const docsExpired = 'driverDocsExpired';
  static const oneDocExpiring = 'driverOneDocExpiring';
  static const docsExpiring = 'driverDocsExpiring';
  static const docsLoadFailed = 'driverDocsLoadFailed';
  static const noDocsYet = 'driverNoDocsYet';
  static const noDocsExplain = 'driverNoDocsExplain';
  static const viewAction = 'driverViewAction';
  static const downloadAction = 'driverDownloadAction';
  static const sharingOff = 'driverSharingOff';
  static const sharingStarting = 'driverSharingStarting';
  static const sharingPhoneOff = 'driverSharingPhoneOff';
  static const sharingPermissionNeeded = 'driverSharingPermissionNeeded';
  static const sharingBlocked = 'driverSharingBlocked';
  static const sharingStopped = 'driverSharingStopped';
  static const sharingSendFailed = 'driverSharingSendFailed';
  static const sharingWeakGps = 'driverSharingWeakGps';
  static const sharingOn = 'driverSharingOn';
  static const sharingWaitingGps = 'driverSharingWaitingGps';
  static const openLocationSettings = 'driverOpenLocationSettings';
  static const openAppSettings = 'driverOpenAppSettings';
  static const pointsWaiting = 'driverPointsWaiting';
  static const delayReportedLine = 'driverDelayReportedLine';
  static const routePercent = 'driverRoutePercent';
  static const nextStopLine = 'driverNextStopLine';
  static const arrivalIn = 'driverArrivalIn';
  static const trackingLoadFailed = 'driverTrackingLoadFailed';
  static const tripNotificationTitle = 'driverTripNotificationTitle';
  static const tripNotificationBody = 'driverTripNotificationBody';
  static const stateDue = 'driverStateDue';
  static const stateLate = 'driverStateLate';
  static const stateDraft = 'driverStateDraft';
  static const stateSentWaiting = 'driverStateSentWaiting';
  static const stateApproved = 'driverStateApproved';
  static const stateSentBack = 'driverStateSentBack';
  static const nothingDue = 'driverNothingDue';
  static const noReportSent = 'driverNoReportSent';
  static const companySays = 'driverCompanySays';
  static const reportSent = 'driverReportSent';
  static const draftSaved = 'driverDraftSaved';
  static const yesAnswer = 'driverYesAnswer';
  static const noAnswer = 'driverNoAnswer';
  static const filesAttached = 'driverFilesAttached';
  static const attachAction = 'driverAttachAction';
  static const sentBackBy = 'driverSentBackBy';
  static const approvedByCompany = 'driverApprovedByCompany';
  static const sentWaitingCompany = 'driverSentWaitingCompany';
  static const addPhoto = 'driverAddPhoto';
  static const addProof = 'driverAddProof';
  static const odometer = 'driverOdometer';
  static const mustPass = 'driverMustPass';
  static const warningWord = 'driverWarningWord';
  static const tripStartedLocationOn = 'driverTripStartedLocationOn';
  static const automaticChecks = 'driverAutomaticChecks';
  static const answerThese = 'driverAnswerThese';
  static const mustPassExplain = 'driverMustPassExplain';
  static const overrideReason = 'driverOverrideReason';
  static const abraMinimum = 'driverAbraMinimum';
  static const startTripButton = 'driverStartTripButton';
  static const answerToStart = 'driverAnswerToStart';
  static const endTripButton = 'driverEndTripButton';

  static const shareOff = 'driverShareOff';
  static const shareStarting = 'driverShareStarting';
  static const sharePhoneOff = 'driverSharePhoneOff';
  static const shareNeedsPermission = 'driverShareNeedsPermission';
  static const shareBlocked = 'driverShareBlocked';
  static const shareStopped = 'driverShareStopped';
  static const shareSendFailed = 'driverShareSendFailed';
  static const shareWeakGps = 'driverShareWeakGps';
  static const shareOn = 'driverShareOn';
  static const shareWaitingGps = 'driverShareWaitingGps';
  static const shareTryAgain = 'driverShareTryAgain';
  static const shareOpenLocation = 'driverShareOpenLocation';
  static const shareOpenApp = 'driverShareOpenApp';
  static const sharePointsWaiting = 'driverSharePointsWaiting';
  static const shareDelay = 'driverShareDelay';
  static const shareProgress = 'driverShareProgress';
  static const shareNextStop = 'driverShareNextStop';
  static const shareEta = 'driverShareEta';
  static const shareEtaPassed = 'driverShareEtaPassed';
  static const shareOffRoute = 'driverShareOffRoute';
  static const shareLoadFailed = 'driverShareLoadFailed';
  static const shareNotificationsOff = 'driverShareNotificationsOff';
  static const shareTurnOnNotifications = 'driverShareTurnOnNotifications';
  static const shareNoticeTitle = 'driverShareNoticeTitle';
  static const shareNoticeText = 'driverShareNoticeText';
  static const mapTitle = 'driverMapTitle';
  static const mapSemantics = 'driverMapSemantics';
  static const mapNavigate = 'driverMapNavigate';
  static const mapMyBus = 'driverMapMyBus';
  static const mapWholeRoute = 'driverMapWholeRoute';
  static const mapTraffic = 'driverMapTraffic';
  static const mapRefresh = 'driverMapRefresh';
  static const mapFullScreen = 'driverMapFullScreen';
  static const mapNoData = 'driverMapNoData';
  static const mapNoGoogle = 'driverMapNoGoogle';
  static const mapLastPosition = 'driverMapLastPosition';
  static const mapYourBus = 'driverMapYourBus';
  static const mapStop = 'driverMapStop';
  static const Set<String> all = <String>{
    tabHome,
    tabTrip,
    tabReports,
    tabAlerts,
    tabProfile,
    hello,
    noTripToday,
    tripsAppearHere,
    upcomingTrips,
    openTrip,
    startBoarding,
    startTrip,
    reportDelay,
    endTrip,
    resumeTrip,
    checkIn,
    checkedIn,
    scanTicket,
    verifyCheckIn,
    reportDelayTitle,
    howLate,
    delayReason,
    confirmNotify,
    traffic,
    breakdown,
    weather,
    policeCheck,
    passengers,
    boardingAt,
    noPassengers,
    locationActive,
    progressCovered,
    nextStop,
    gpsLive,
    sosTitle,
    whatHappened,
    sendSos,
    sosAccident,
    sosBreakdown,
    sosMedical,
    sosThreat,
    reportsIntro,
    toSend,
    reportNow,
    sentByYou,
    saveDraft,
    sendReport,
    attachReceipt,
    receiptAttached,
    profile,
    licence,
    validTill,
    company,
    phone,
    tripsDone,
    upcoming,
    signOut,
    language,
    notificationsTitle,
    markAllRead,
    noNotifications,
    aiGreeting,
    aiNextStop,
    aiWhoMissing,
    aiHowManyBoard,
    aiReportDelay,
    aiTripSummary,
      welcomeCaption,
    welcomeHeroLine1,
    welcomeHeroLine2,
    welcomeHeroLine3,
    welcomeHeroSupporting,
    welcomeTripsTitle,
    welcomeTripsTagline,
    welcomeTripsBody,
    welcomeTripsPoint1,
    welcomeTripsPoint2,
    welcomeTripsPoint3,
    welcomePassengersTitle,
    welcomePassengersTagline,
    welcomePassengersBody,
    welcomePassengersPoint1,
    welcomePassengersPoint2,
    welcomePassengersPoint3,
    welcomeChecklistTitle,
    welcomeChecklistTagline,
    welcomeChecklistBody,
    welcomeChecklistPoint1,
    welcomeChecklistPoint2,
    welcomeChecklistPoint3,
    welcomeLiveTitle,
    welcomeLiveTagline,
    welcomeLiveBody,
    welcomeLivePoint1,
    welcomeLivePoint2,
    welcomeLivePoint3,
    welcomeSosTitle,
    welcomeSosTagline,
    welcomeSosBody,
    welcomeSosPoint1,
    welcomeSosPoint2,
    welcomeSosPoint3,
    welcomeStatTripsToday,
    welcomeStatPassengersToday,
    welcomeStatUpcoming,
    welcomeBrandName,
    myBuses,
    beforeYouStart,
    phoneInvalid,
    otpSentTo,
    otpSendFailed,
    codeRequired,
    codeFailed,
    passwordRequired,
    signInFailed,
    driversOnly,
    chooseOwnPasswordFirst,
    choosePasswordTitle,
    choosePasswordBody,
    newPassword,
    typeItAgain,
    passwordTooShort,
    passwordsDiffer,
    passwordSaveFailed,
    savePassword,
    brandDriver,
    signInIntro,
    loginTitle,
    loginWithPassword,
    loginWithCode,
    mobileNumber,
    passwordLabel,
    hidePassword,
    showPassword,
    otpCodeLabel,
    otpCodeHint,
    verifyStartShift,
    sendCode,
    changeNumber,
    sosDial112,
    sosSentNoLocation,
    sosSentWithLocation,
    sosFailed,
    sosCall112,
    sosExplain,
    sosPhonePolice,
    justNow,
    minutesAgo,
    hoursAgo,
    daysAgo,
    notificationsLoadFailed,
    notificationsEmptyBody,
    retry,
    boardingStartedToast,
    boardingFailed,
    tripStartedToast,
    tripStartFailed,
    delayReportedToast,
    delayFailed,
    tripEndedToast,
    tripEndFailed,
    passengerCheckedIn,
    checkInFailed,
    ticketVerified,
    ticketInvalid,
    scanHelpNoCamera,
    scanQr,
    checkInDone,
    pnrNotFound,
    pnrAlreadyIn,
    busDocuments,
    tripsLoadFailed,
    assignedTripsAppear,
    noOtherTrips,
    tripWord,
    departsLine,
    statusScheduled,
    statusBoardingOpen,
    statusInTransit,
    statusDelayed,
    statusCompleted,
    statusCancelled,
    routeWord,
    busDepartsLine,
    delayLine,
    startTripInTransit,
    estimatedDelay,
    minutesShort,
    reasonLabel,
    reasonRoadBlock,
    reasonPassengerMedical,
    delayNoteLabel,
    delayNoteHint,
    noActiveTripToday,
    manifestFailed,
    passengersCount,
    noBookedPassengers,
    passengerWord,
    pnrSeatLine,
    boardingLine,
    scanTitle,
    scanHelp,
    scanHint,
    driverWord,
    darkMode,
    darkActive,
    lightActive,
    noConnection,
    noConnectionYours,
    somethingWrong,
    signInAgain,
    docExpiredOn,
    docExpiresToday,
    docExpiresInOneDay,
    docExpiresInDays,
    docValidTill,
    busesLoadFailed,
    noBusYet,
    noBusExplain,
    oneDocExpired,
    docsExpired,
    oneDocExpiring,
    docsExpiring,
    docsLoadFailed,
    noDocsYet,
    noDocsExplain,
    viewAction,
    downloadAction,
    sharingOff,
    sharingStarting,
    sharingPhoneOff,
    sharingPermissionNeeded,
    sharingBlocked,
    sharingStopped,
    sharingSendFailed,
    sharingWeakGps,
    sharingOn,
    sharingWaitingGps,
    openLocationSettings,
    openAppSettings,
    pointsWaiting,
    delayReportedLine,
    routePercent,
    nextStopLine,
    arrivalIn,
    trackingLoadFailed,
    tripNotificationTitle,
    tripNotificationBody,
    stateDue,
    stateLate,
    stateDraft,
    stateSentWaiting,
    stateApproved,
    stateSentBack,
    nothingDue,
    noReportSent,
    companySays,
    reportSent,
    draftSaved,
    yesAnswer,
    noAnswer,
    filesAttached,
    attachAction,
    sentBackBy,
    approvedByCompany,
    sentWaitingCompany,
    addPhoto,
    addProof,
    odometer,
    mustPass,
    warningWord,
    tripStartedLocationOn,
    automaticChecks,
    answerThese,
    mustPassExplain,
    overrideReason,
    abraMinimum,
    startTripButton,
    answerToStart,
    endTripButton,
    shareOff,
    shareStarting,
    sharePhoneOff,
    shareNeedsPermission,
    shareBlocked,
    shareStopped,
    shareSendFailed,
    shareWeakGps,
    shareOn,
    shareWaitingGps,
    shareTryAgain,
    shareOpenLocation,
    shareOpenApp,
    sharePointsWaiting,
    shareDelay,
    shareProgress,
    shareNextStop,
    shareEta,
    shareEtaPassed,
    shareOffRoute,
    shareLoadFailed,
    shareNotificationsOff,
    shareTurnOnNotifications,
    shareNoticeTitle,
    shareNoticeText,
    mapTitle,
    mapSemantics,
    mapNavigate,
    mapMyBus,
    mapWholeRoute,
    mapTraffic,
    mapRefresh,
    mapFullScreen,
    mapNoData,
    mapNoGoogle,
    mapLastPosition,
    mapYourBus,
    mapStop,
};
}
