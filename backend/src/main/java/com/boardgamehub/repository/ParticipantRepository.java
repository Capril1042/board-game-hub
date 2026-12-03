package com.boardgamehub.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.boardgamehub.domain.Participant;

public interface ParticipantRepository extends JpaRepository<Participant, UUID> {

    /**
     * Looks up a participant by token hash. Compares the {@code CHAR(64)} column directly, so the
     * {@code uq_participant_token_hash} index is used; do not wrap the column in a function or cast
     * the parameter to {@code text} in custom queries.
     */
    Optional<Participant> findByTokenHash(String tokenHash);

    /** Oldest first; participants created at the same instant are ordered by id so the order is stable. */
    List<Participant> findByGameNight_IdOrderByCreatedAtAscIdAsc(UUID gameNightId);
}
