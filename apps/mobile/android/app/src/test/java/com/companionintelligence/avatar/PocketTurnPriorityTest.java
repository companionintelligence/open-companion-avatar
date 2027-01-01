package com.companionintelligence.avatar;

import static org.junit.Assert.*;
import org.junit.Test;

public class PocketTurnPriorityTest {
    private static final class ThreadState implements PocketTurnPriority.Scheduler {
        int priority, changes;
        boolean restricted;
        public int get() { return priority; }
        public void set(int value) {
            if (restricted) throw new SecurityException();
            priority = value;
            changes++;
        }
    }

    @Test public void exceptionalExitRestoresTheActualStartingPriority() {
        ThreadState state = new ThreadState();
        state.priority = 3;
        try (PocketTurnPriority ignored = PocketTurnPriority.acquire(state)) {
            assertEquals(-2, state.priority);
            try (PocketTurnPriority inner = PocketTurnPriority.acquire(state)) {
                assertEquals(-2, state.priority);
            }
            assertEquals(-2, state.priority);
            throw new IllegalStateException("decode failed");
        } catch (IllegalStateException expected) {
            assertEquals(3, state.priority);
            assertEquals(2, state.changes);
        }
    }

    @Test public void neverDowngradeAHigherPriorityWorker() {
        ThreadState state = new ThreadState();
        state.priority = -4;
        try (PocketTurnPriority ignored = PocketTurnPriority.acquire(state)) {
            assertEquals(-4, state.priority);
        }
        assertEquals(0, state.changes);
    }

    @Test public void denialWhileEnteringOrLeavingNeverBreaksTheTurn() {
        ThreadState state = new ThreadState();
        state.restricted = true;
        try (PocketTurnPriority ignored = PocketTurnPriority.acquire(state)) {
            assertEquals(0, state.priority);
        }
        state.restricted = false;
        try (PocketTurnPriority ignored = PocketTurnPriority.acquire(state)) {
            assertEquals(-2, state.priority);
            state.restricted = true;
        }
        assertEquals(1, state.changes);
    }
}
