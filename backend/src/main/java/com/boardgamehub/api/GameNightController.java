package com.boardgamehub.api;

import java.net.URI;

import jakarta.validation.Valid;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import com.boardgamehub.api.dto.AddGameOptionRequest;
import com.boardgamehub.api.dto.CastVoteRequest;
import com.boardgamehub.api.dto.CreateGameNightRequest;
import com.boardgamehub.api.dto.GameNightOverviewResponse;
import com.boardgamehub.api.dto.GameOptionResponse;
import com.boardgamehub.api.dto.JoinGameNightRequest;
import com.boardgamehub.api.dto.ParticipantSessionResponse;
import com.boardgamehub.service.GameNightService;
import com.boardgamehub.service.GameOptionService;
import com.boardgamehub.service.ParticipantService;
import com.boardgamehub.service.ParticipantSession;
import com.boardgamehub.service.VoteService;

/**
 * The game night API. Each endpoint calls one service method and maps its result; validation,
 * authentication and conflict detection happen in the service layer, and {@link ApiExceptionHandler}
 * turns their exceptions into problem details.
 *
 * <p>Creating and joining return the raw participant token, so those responses are sent with
 * {@code Cache-Control: no-store}. Adding games and voting require the token in the
 * {@value #PARTICIPANT_TOKEN_HEADER} header. The header is optional at the HTTP level: a missing one
 * reaches the service as {@code null}, which rejects it exactly like an unknown token (401).
 */
@RestController
@RequestMapping("/api/game-nights")
public class GameNightController {

    public static final String PARTICIPANT_TOKEN_HEADER = "X-Participant-Token";

    private final GameNightService gameNightService;
    private final ParticipantService participantService;
    private final GameOptionService gameOptionService;
    private final VoteService voteService;

    public GameNightController(GameNightService gameNightService, ParticipantService participantService,
            GameOptionService gameOptionService, VoteService voteService) {
        this.gameNightService = gameNightService;
        this.participantService = participantService;
        this.gameOptionService = gameOptionService;
        this.voteService = voteService;
    }

    /** Creates a game night with its creator as the first participant; 201 with the creator's session. */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<ParticipantSessionResponse> createGameNight(@Valid @RequestBody CreateGameNightRequest request) {
        ParticipantSession session = gameNightService.createGameNight(request.title(), request.displayName());
        URI location = ServletUriComponentsBuilder.fromCurrentContextPath()
                .path("/api/game-nights/{shareCode}")
                .buildAndExpand(session.shareCode())
                .toUri();
        return ResponseEntity.created(location)
                .cacheControl(CacheControl.noStore())
                .body(ParticipantSessionResponse.from(session));
    }

    /** The public overview; no token needed. */
    @GetMapping("/{shareCode}")
    public GameNightOverviewResponse getOverview(@PathVariable String shareCode) {
        return GameNightOverviewResponse.from(gameNightService.getPublicOverview(shareCode));
    }

    /** Joins the game night; 201 with the new participant's session. */
    @PostMapping(path = "/{shareCode}/participants", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<ParticipantSessionResponse> join(@PathVariable String shareCode,
            @Valid @RequestBody JoinGameNightRequest request) {
        ParticipantSession session = participantService.join(shareCode, request.displayName());
        return ResponseEntity.status(HttpStatus.CREATED)
                .cacheControl(CacheControl.noStore())
                .body(ParticipantSessionResponse.from(session));
    }

    /** Adds a game option credited to the caller; 201 with the new option. */
    @PostMapping(path = "/{shareCode}/games", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<GameOptionResponse> addGameOption(@PathVariable String shareCode,
            @RequestHeader(name = PARTICIPANT_TOKEN_HEADER, required = false) String token,
            @Valid @RequestBody AddGameOptionRequest request) {
        GameOptionResponse option = GameOptionResponse.from(
                gameOptionService.addGameOption(shareCode, token, request.name()));
        return ResponseEntity.status(HttpStatus.CREATED).body(option);
    }

    /** Casts or changes the caller's vote; 204. */
    @PutMapping(path = "/{shareCode}/votes", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Void> castVote(@PathVariable String shareCode,
            @RequestHeader(name = PARTICIPANT_TOKEN_HEADER, required = false) String token,
            @Valid @RequestBody CastVoteRequest request) {
        voteService.castVote(shareCode, token, request.gameOptionId());
        return ResponseEntity.noContent().build();
    }
}
