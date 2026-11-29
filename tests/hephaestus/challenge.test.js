import test from 'node:test';
import { check_course_reachable } from '../course_reachability.js';

test('the Hephaestus challenge course is open floor with a route for every leg', check_course_reachable);
