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
  };
}
