import { findUndeclaredEndpoints } from '../services/endpoint-access-declaration.check';
import { DriverCoreDriverController } from '../../drivers/driver_core_driver';
import { TrackingAdminManageController } from '../../live-tracking/tracking_admin_manage';
import { TrackingClientManageController } from '../../live-tracking/tracking_client_manage';
import { TrackingCustomerController } from '../../live-tracking/tracking_customer';
import { TrackingDriverController } from '../../live-tracking/tracking_driver';
import { TrackingPublicController } from '../../live-tracking/tracking_public';
import { SosAdminManageController } from '../../women-safety/sos_admin_manage';
import { IncidentsAdminManageController } from '../../women-safety/incidents_admin_manage';
import { SosCustomerController } from '../../women-safety/sos_customer';
import { SosDriverController } from '../../women-safety/sos_driver';
import { SharingCustomerController, SharingPublicController } from '../../women-safety/sharing_customer';

describe('Phase 5 Endpoint Access Declarations', () => {
  it('ensures all 12 Phase 5 controller endpoints have a valid access declaration', () => {
    const controllers = [
      DriverCoreDriverController,
      TrackingAdminManageController,
      TrackingClientManageController,
      TrackingCustomerController,
      TrackingDriverController,
      TrackingPublicController,
      SosAdminManageController,
      IncidentsAdminManageController,
      SosCustomerController,
      SosDriverController,
      SharingCustomerController,
      SharingPublicController,
    ];

    const undeclared = findUndeclaredEndpoints(controllers);
    expect(undeclared).toEqual([]);
  });
});
