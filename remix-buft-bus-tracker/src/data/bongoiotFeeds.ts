export interface BongoIotFeedSpec {
  fleetId: string;
  linkId: string;
  vehicleType: 'Bus' | 'Default';
  plateHint: string;
  url: string;
}

// Exact 25 unique BongoIoT quickview links supplied for BUFT fleet
// Note: Link #6 in the raw list was a duplicate of 415635 (Bus 02), so Bus 10 has no unique BongoIoT link yet.
export const BONGOIOT_FEEDS: BongoIotFeedSpec[] = [
  { fleetId: 'bus-01', linkId: '415634', vehicleType: 'Bus', plateHint: '01-TATA - (DM SA 12-0041)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM0JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-02', linkId: '415635', vehicleType: 'Default', plateHint: '02-TATA - (DM SA 12-0044)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM1JkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==' },
  { fleetId: 'bus-03', linkId: '415636', vehicleType: 'Bus', plateHint: '03-TATA - (DM SA 12-0042)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM2JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-04', linkId: '415637', vehicleType: 'Bus', plateHint: '04-TATA - (DM SA 12-0040)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM3JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-05', linkId: '415639', vehicleType: 'Bus', plateHint: '05-TATA - (DM SA 12-0039)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM5JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-06', linkId: '415641', vehicleType: 'Bus', plateHint: '06-TATA - (DM SA 12-0043)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQxJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-07', linkId: '415642', vehicleType: 'Default', plateHint: '07-TATA - (DM SA 12-0037)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQyJkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==' },
  { fleetId: 'bus-08', linkId: '415643', vehicleType: 'Default', plateHint: '08-TATA - (DM SA 12-0045)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQzJkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==' },
  { fleetId: 'bus-09', linkId: '415646', vehicleType: 'Bus', plateHint: '09-TATA - (DM SA 12-0038)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQ2JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  // bus-10 intentionally omitted: duplicate 415635 was sent instead of Bus 10's unique link
  { fleetId: 'bus-11', linkId: '415648', vehicleType: 'Bus', plateHint: '11-Volvo Eicher - (DM SA 11-0406)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQ4JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-12', linkId: '415649', vehicleType: 'Default', plateHint: '12-Volvo Eicher - (DM SA 11-0407)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQ5JkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==' },
  { fleetId: 'bus-13', linkId: '415650', vehicleType: 'Bus', plateHint: '13-Volvo Eicher - (DM SA 11-0408)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUwJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-14', linkId: '415651', vehicleType: 'Default', plateHint: '14-Volvo Eicher - (DM SA 11-0409)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUxJkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==' },
  { fleetId: 'bus-15', linkId: '415652', vehicleType: 'Bus', plateHint: '15-Volvo Eicher - (DM SA 11-0410)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUyJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-16', linkId: '415653', vehicleType: 'Bus', plateHint: '16-Volvo Eicher - (DM SA 11-0411)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUzJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-17', linkId: '415654', vehicleType: 'Bus', plateHint: '17-Volvo Eicher - (DM SA 11-0412)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU0JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-18', linkId: '415655', vehicleType: 'Bus', plateHint: '18-Volvo Eicher - (DM SA 11-0413)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU1JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-23', linkId: '415656', vehicleType: 'Bus', plateHint: '23-Volvo Eicher - (DM SA 11-0513)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU2JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-24', linkId: '415657', vehicleType: 'Bus', plateHint: '24 Volvo Eicher - (DM SA 11-0514)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU3JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-25', linkId: '415690', vehicleType: 'Bus', plateHint: 'Fuel -25-Volvo Eicher - (DM SA 11-0515)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjkwJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'bus-26', linkId: '415658', vehicleType: 'Bus', plateHint: '26-Volvo Eicher - (DM SA 11-0516)', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU4JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'hire-nahid', linkId: '415675', vehicleType: 'Bus', plateHint: 'RENT-BRTC-DM BA 15-5925', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1Njc1JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'hire-khalekh', linkId: '415677', vehicleType: 'Bus', plateHint: 'RENT-BRTC-DM BA 15-5096', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1Njc3JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'hire-imran', linkId: '415681', vehicleType: 'Bus', plateHint: 'RENT DM BA 14-7131', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjgxJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
  { fleetId: 'hire-jamal', linkId: '415683', vehicleType: 'Bus', plateHint: 'RENT DM BA 11-5880', url: 'https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjgzJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl' },
];

export const BONGOIOT_FEED_BY_FLEET_ID: Record<string, BongoIotFeedSpec> = Object.fromEntries(
  BONGOIOT_FEEDS.map((spec) => [spec.fleetId, spec])
);
