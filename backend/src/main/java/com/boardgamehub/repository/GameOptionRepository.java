package com.boardgamehub.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.boardgamehub.domain.GameOption;

public interface GameOptionRepository extends JpaRepository<GameOption, UUID> {

    /** Oldest first; game options created at the same instant are ordered by id so the order is stable. */
    List<GameOption> findByGameNight_IdOrderByCreatedAtAscIdAsc(UUID gameNightId);
}
