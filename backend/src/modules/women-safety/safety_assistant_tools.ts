import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model } from 'mongoose';
import { AssistantToolRegistry, NO_ARGUMENTS } from '../chatbot/assistant_registry';
import { AvailabilityState } from '../feature-flags/flags_admin_manage.service';
import { SAFETY_SETTINGS_MODEL, type SafetySettings } from './schemas/safety-settings.schema';

/*
 * Women safety help for the customer and the driver: what to do now, the SOS button and the
 * emergency numbers the administrator set in Safety settings (112 and 108, the national police
 * and ambulance numbers, when nothing is saved yet). The assistant never replaces SOS: the first
 * step is always the SOS button and 112.
 *
 * It only reads the saved settings: it never creates the settings document (the admin page does
 * that), so nothing is written by asking for help.
 */
@Injectable()
export class SafetyAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly availability: AvailabilityState,
    @InjectModel(SAFETY_SETTINGS_MODEL) private readonly settings: Model<SafetySettings>,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'safety_help',
      description:
        'Women safety and emergency help: the SOS button, the emergency numbers and what to do now. Use whenever the person feels unsafe, is harassed, there is an accident or a medical emergency, or asks about safety. Always tell them to press SOS and call 112 first.',
      parameters: NO_ARGUMENTS,
      audiences: ['CUSTOMER', 'DRIVER'],
      kind: 'READ',
      run: async ({ actor }) => {
        const saved = await this.settings
          .findOne({ key: 'global_safety_settings' })
          .lean<SafetySettings>()
          .exec();
        const police = saved?.policeNumber || '112';
        const ambulance = saved?.ambulanceNumber || '108';
        const helpline = saved?.safetyHelpline || null;
        const sosOn = await this.availability.isOn('women_safety');
        const driver = actor.userType === 'DRIVER';
        const steps = driver
          ? [
              `In danger or an accident: press the red round SOS button (bottom right of the driver app, during a trip) now, then call ${police}.`,
              `Someone hurt: call ${ambulance} for an ambulance.`,
              'Stop the bus only where it is safe, and keep the doors closed if a person outside is a threat.',
              'Tell your operator as soon as you can.',
            ]
          : [
              sosOn
                ? `In danger: press and hold the SOS button for 3 seconds (on your trip screen and on the Women safety page). It alerts the Abra safety team with your trip and location.`
                : 'The SOS button is switched off in the app right now, so call the police directly.',
              `Call ${police} (police and emergency) at once if you are in danger.`,
              `Medical emergency: call ${ambulance}.`,
              'Share your live trip with family from the Women safety page, and keep your emergency contacts up to date.',
              'Tell the conductor or driver, and move near other passengers.',
            ];
        return {
          sosButton: driver
            ? 'red round SOS button, bottom right of the driver app during a trip'
            : sosOn
              ? 'hold SOS for 3 seconds'
              : 'switched off',
          emergencyNumbers: {
            police,
            ambulance,
            ...(helpline ? { abraSafetyHelpline: helpline } : {}),
          },
          steps,
          note: 'The assistant cannot call for help. Use the SOS button or call the numbers yourself.',
          summary:
            `${steps[0]} Emergency numbers: police ${police}, ambulance ${ambulance}` +
            (helpline ? `, Abra safety helpline ${helpline}` : '') +
            '. I cannot call for help myself, so please use the SOS button or call now.',
        };
      },
    });
  }
}
