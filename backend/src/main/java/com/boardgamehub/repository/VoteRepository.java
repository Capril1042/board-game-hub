package com.boardgamehub.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.boardgamehub.domain.Vote;

public interface VoteRepository extends JpaRepository<Vote, UUID> {

    Optional<Vote> findByParticipant_Id(UUID participantId);

    List<Vote> findByGameNight_Id(UUID gameNightId);
}
