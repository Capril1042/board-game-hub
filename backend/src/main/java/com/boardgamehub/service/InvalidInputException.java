package com.boardgamehub.service;

/** A value supplied by the caller is missing, blank or too long. */
public class InvalidInputException extends RuntimeException {

    private final String field;

    public InvalidInputException(String field, String message) {
        super(message);
        this.field = field;
    }

    /** The name of the invalid input, for example {@code "displayName"}. */
    public String field() {
        return field;
    }
}
