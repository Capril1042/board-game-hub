package com.boardgamehub.repository;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.boardgamehub.domain.GameNight;

public interface GameNightRepository extends JpaRepository<GameNight, UUID> {

    Optional<GameNight> findByShareCode(String shareCode);
}
