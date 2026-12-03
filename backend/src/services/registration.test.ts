import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectMonthConflictMessage } from './registration.js';

describe('buildProjectMonthConflictMessage', () => {
    it('incluye el título y la fecha del evento conflictivo, en español', () => {
        const message = buildProjectMonthConflictMessage({
            title: 'Vuela con salud - sesión 2',
            startsAt: new Date('2027-03-05T10:00:00.000Z'),
        });

        assert.equal(
            message,
            'Ya estás inscrito este mes en «Vuela con salud - sesión 2» (5 de marzo de 2027). Cancela esa inscripción antes de inscribirte en este evento.',
        );
    });

    it('usa la fecha en huso de Madrid, no en UTC (cerca de medianoche)', () => {
        // 23:30 UTC del 31 de enero ya son las 00:30 del 1 de febrero en Madrid.
        const message = buildProjectMonthConflictMessage({
            title: 'Evento de prueba',
            startsAt: new Date('2027-01-31T23:30:00.000Z'),
        });

        assert.match(message, /1 de febrero de 2027/);
    });
});
