export type RuleItemType = 'auto' | 'yesno' | 'choice' | 'number';
export type RuleLevel = 'BLOCK' | 'WARN';
export type RuleScope = 'ALL' | 'LONG' | 'SLEEPER' | 'SEATER';

export interface RuleItem {
  id: string;
  label: string;
  type: RuleItemType;
  opts?: string[];
  bad?: string;
  level: RuleLevel;
  photo?: boolean;
  scope: RuleScope;
  active: boolean;
  locked?: boolean;
  auto?: string; // 'licence' | 'busdocs' | 'location' | 'rest' | 'manifest'
  optional?: boolean;
}

export type ReportFieldType = 'text' | 'number' | 'yesno' | 'choice' | 'photo' | 'file' | 'auto';
export type ReportFrequency = 'DAILY' | 'WEEKLY' | 'EVENT';

export interface ReportTypeField {
  id: string;
  label: string;
  type: ReportFieldType;
  required?: boolean;
  opts?: string[];
  auto?: string;
}

export interface ReportType {
  id: string;
  name: string;
  freq: ReportFrequency;
  dueTime?: string;
  dueDay?: string;
  active: boolean;
  fields: ReportTypeField[];
}

export const DEFAULT_PRE_ITEMS: RuleItem[] = [
  {
    id: 'licence_valid',
    label: 'Your driving licence is valid',
    type: 'auto',
    auto: 'licence',
    locked: true,
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'bus_docs_valid',
    label: 'Bus papers are valid (RC, insurance, permit, fitness, pollution)',
    type: 'auto',
    auto: 'busdocs',
    locked: true,
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'location_on',
    label: 'Location sharing is on',
    type: 'auto',
    auto: 'location',
    locked: true,
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'fit',
    locked: true,
    label: 'I am fit to drive and well rested',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'rest',
    label: 'At least 8 hours of rest since your last trip',
    type: 'auto',
    auto: 'rest',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'alcohol',
    locked: true,
    label: 'Alcohol test result',
    type: 'choice',
    opts: ['Negative', 'Positive'],
    bad: 'Positive',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
  },
  {
    id: 'tyres',
    label: 'Tyres, pressure and wheel nuts checked',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'brakes',
    label: 'Brakes checked',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'lights',
    label: 'Headlights, indicators, horn and wipers work',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'fuel',
    label: 'Fuel level',
    type: 'choice',
    opts: ['Full', 'Half', 'Low'],
    bad: 'Low',
    level: 'WARN',
    scope: 'ALL',
    active: true,
  },
  {
    id: 'first_aid',
    label: 'First-aid kit is on the bus',
    type: 'yesno',
    bad: 'No',
    level: 'WARN',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'extinguisher',
    label: 'Fire extinguisher is on the bus and not expired',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'exit',
    label: 'Emergency exit and hammer are in place',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'cctv',
    label: 'CCTV and GPS device work',
    type: 'yesno',
    bad: 'No',
    level: 'WARN',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'clean',
    label: 'Bus is clean',
    type: 'yesno',
    bad: 'No',
    level: 'WARN',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'odo',
    label: 'Start odometer reading (km)',
    type: 'number',
    photo: true,
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'conductor',
    label: 'Conductor is present',
    type: 'yesno',
    bad: 'No',
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'second',
    label: 'A second driver is on board',
    type: 'yesno',
    bad: 'No',
    scope: 'LONG',
    level: 'WARN',
    active: true,
    opts: [],
  },
  {
    id: 'manifest',
    label: 'Passengers are checked in',
    type: 'auto',
    auto: 'manifest',
    level: 'WARN',
    scope: 'ALL',
    active: true,
    opts: [],
  },
];

export const DEFAULT_END_ITEMS: RuleItem[] = [
  {
    id: 'odo_end',
    label: 'End odometer reading (km)',
    type: 'number',
    photo: true,
    level: 'BLOCK',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'damage',
    label: 'The bus has new damage',
    type: 'yesno',
    bad: 'Yes',
    level: 'WARN',
    photo: true,
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'lost',
    label: 'Passengers left something on the bus',
    type: 'yesno',
    bad: 'Yes',
    level: 'WARN',
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'fuel_add',
    label: 'Fuel filled today (litres)',
    type: 'number',
    level: 'WARN',
    optional: true,
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'cash',
    label: 'Cash collected (Rs)',
    type: 'number',
    level: 'WARN',
    optional: true,
    scope: 'ALL',
    active: true,
    opts: [],
  },
  {
    id: 'parked',
    label: 'The bus is locked and parked safely',
    type: 'yesno',
    bad: 'No',
    level: 'WARN',
    scope: 'ALL',
    active: true,
    opts: [],
  },
];

export const DEFAULT_REPORTS: ReportType[] = [
  {
    id: 'daily',
    name: 'Daily report',
    freq: 'DAILY',
    dueTime: '22:00',
    dueDay: '',
    active: true,
    fields: [
      { id: 'trips', label: 'Trips today', type: 'auto', auto: 'trips' },
      { id: 'km', label: 'Distance', type: 'auto', auto: 'km' },
      { id: 'pax', label: 'Passengers carried', type: 'auto', auto: 'pax' },
      { id: 'noshow', label: 'Passengers who did not turn up', type: 'auto', auto: 'noshow' },
      { id: 'delays', label: 'Delays', type: 'auto', auto: 'delays' },
      { id: 'ontime', label: 'On time', type: 'auto', auto: 'ontime' },
      { id: 'sos', label: 'SOS alerts', type: 'auto', auto: 'sos' },
      { id: 'checks', label: 'Trip checklists', type: 'auto', auto: 'checks' },
      { id: 'fuel_l', label: 'Fuel filled (litres)', type: 'number' },
      { id: 'fuel_amt', label: 'Fuel amount (Rs)', type: 'number' },
      { id: 'toll', label: 'Toll paid (Rs)', type: 'number' },
      { id: 'other', label: 'Other expenses (Rs)', type: 'number' },
      { id: 'receipts', label: 'Receipts (fuel, toll, other)', type: 'file' },
      { id: 'incident', label: 'Any incident today?', type: 'yesno', required: true },
      { id: 'incident_note', label: 'If yes, what happened', type: 'text' },
      { id: 'bus_problem', label: 'Problems with the bus', type: 'text' },
      { id: 'notes', label: 'Notes for the team', type: 'text' },
    ],
  },
  {
    id: 'weekly',
    name: 'Weekly report',
    freq: 'WEEKLY',
    dueTime: '20:00',
    dueDay: 'Sun',
    active: true,
    fields: [
      { id: 'summary', label: 'This week', type: 'auto', auto: 'week' },
      { id: 'ontime', label: 'On time', type: 'auto', auto: 'ontime' },
      { id: 'sos', label: 'SOS alerts', type: 'auto', auto: 'sos' },
      { id: 'checks', label: 'Trip checklists', type: 'auto', auto: 'checks' },
      { id: 'rest_days', label: 'Rest days taken', type: 'number', required: true },
      { id: 'issues', label: 'Problems this week', type: 'text' },
      { id: 'comments', label: 'Your comments', type: 'text', required: true },
    ],
  },
  {
    id: 'incident',
    name: 'Incident report',
    freq: 'EVENT',
    dueTime: '',
    dueDay: '',
    active: true,
    fields: [
      {
        id: 'type',
        label: 'What kind of incident',
        type: 'choice',
        required: true,
        opts: ['Accident', 'Breakdown', 'Theft', 'Passenger dispute', 'Police stop', 'Other'],
      },
      { id: 'what', label: 'What happened', type: 'text', required: true },
      { id: 'injuries', label: 'Was anyone hurt?', type: 'yesno', required: true },
      { id: 'photos', label: 'Photos', type: 'photo', required: true },
      { id: 'informed', label: 'Who did you inform', type: 'text' },
    ],
  },
  {
    id: 'defect',
    name: 'Bus problem report',
    freq: 'EVENT',
    dueTime: '',
    dueDay: '',
    active: true,
    fields: [
      {
        id: 'part',
        label: 'Which part',
        type: 'choice',
        required: true,
        opts: ['Tyres', 'Brakes', 'Engine', 'AC', 'Lights', 'Body', 'Seats', 'Other'],
      },
      {
        id: 'severity',
        label: 'How serious',
        type: 'choice',
        required: true,
        opts: ['Can still run', 'Fix soon', 'Do not run'],
      },
      { id: 'description', label: 'What is wrong', type: 'text', required: true },
      { id: 'photo', label: 'Photo', type: 'photo' },
    ],
  },
  {
    id: 'expense',
    name: 'Expense claim',
    freq: 'EVENT',
    dueTime: '',
    dueDay: '',
    active: true,
    fields: [
      { id: 'amount', label: 'Amount (Rs)', type: 'number', required: true },
      {
        id: 'category',
        label: 'What for',
        type: 'choice',
        required: true,
        opts: ['Fuel', 'Toll', 'Food', 'Repair', 'Parking', 'Other'],
      },
      { id: 'receipt', label: 'Receipt', type: 'file', required: true },
      { id: 'note', label: 'Note', type: 'text' },
    ],
  },
];
