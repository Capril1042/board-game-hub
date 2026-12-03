package com.boardgamehub.service;

/**
 * The participant token is missing, unknown or belongs to another game night. All three cases use
 * the same exception and message, so the error does not reveal which one occurred.
 */
public class InvalidParticipantTokenException extends RuntimeException {

    public InvalidParticipantTokenException() {
        super("Invalid participant token");
    }
}
