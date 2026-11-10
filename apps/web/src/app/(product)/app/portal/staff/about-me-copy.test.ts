import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aboutMePurpose,
  showClassroomAboutCards,
  staffHomeKicker,
  staffHomePurpose,
} from './about-me-copy';

describe('About Me classroom cards', () => {
  it('hides form-class and teaching cards for operational roles', () => {
    for (const role of [
      'health_officer',
      'librarian',
      'driver',
      'bus_coordinator',
      'bursar',
      'accounts',
      'storekeeper',
      'house_master',
    ]) {
      assert.equal(showClassroomAboutCards([role]), false, role);
    }
  });

  it('keeps the cards for teachers and school admins even with an extra ops role', () => {
    assert.equal(showClassroomAboutCards(['teacher']), true);
    assert.equal(showClassroomAboutCards(['school_admin', 'bursar']), true);
    assert.equal(showClassroomAboutCards(['teacher', 'librarian']), true);
  });
});

describe('role purpose copy', () => {
  it('does not mention form class for health officer, librarian, driver, bursar or storekeeper', () => {
    for (const role of ['health_officer', 'librarian', 'driver', 'bus_coordinator', 'bursar', 'accounts', 'storekeeper', 'house_master']) {
      assert.doesNotMatch(aboutMePurpose([role]), /form class/i);
      assert.match(aboutMePurpose([role]), /this school host|this host/);
    }
  });

  it('keeps form-class wording for teachers', () => {
    assert.match(aboutMePurpose(['teacher']), /form class/i);
  });

  it('names clinic, library, transport, accounts and store on home purpose', () => {
    assert.match(staffHomePurpose(['health_officer']), /Clinic/i);
    assert.match(staffHomePurpose(['librarian']), /Library/i);
    assert.match(staffHomePurpose(['driver']), /transport/i);
    assert.match(staffHomePurpose(['bursar']), /collections/i);
    assert.match(staffHomePurpose(['storekeeper']), /store/i);
    assert.match(staffHomePurpose(['storekeeper']), /Transport, hostels, boarders, library and medics stay off/i);
    assert.equal(staffHomeKicker(['health_officer'], 'Demo'), 'Clinic dashboard');
    assert.equal(staffHomeKicker(['house_master'], 'Demo'), 'Hostel dashboard');
    assert.match(staffHomePurpose(['house_master']), /hostel/i);
    assert.match(staffHomePurpose(['house_master']), /Transport stays off/i);
    assert.match(aboutMePurpose(['house_master']), /house-master/i);
  });
});
